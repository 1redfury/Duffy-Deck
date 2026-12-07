package Plugins::SmartLibraryIndexer::Plugin;

use strict;
use warnings;
use base qw(Slim::Plugin::Base);

use Cwd qw(realpath);
use File::Basename qw(basename dirname);
use File::Spec;
use IO::Socket::INET;
use POSIX qw(strftime WNOHANG);
BEGIN {
    eval { require Time::HiRes; Time::HiRes->import('time'); };
}

sub _safeMove {
    my ($src, $dst) = @_;
    return 1 if rename($src, $dst);
    if (eval { require File::Copy; 1 }) {
        return File::Copy::move($src, $dst) ? 1 : 0;
    }
    return 0;
}

use Slim::Control::Request;
use Slim::Networking::Select;
use Slim::Utils::Log;
use Slim::Utils::OSDetect;
use Slim::Utils::Prefs;
use Slim::Utils::Timers;

my $log = Slim::Utils::Log->addLogCategory({
    category     => 'plugin.smartlibraryindexer',
    defaultLevel => 'INFO',
});

my $prefs       = preferences('plugin.smartlibraryindexer');
my $serverPrefs = preferences('server');

my %PURE_AUDIO_EXTS = map { $_ => 1 } qw(
    flac dsf dff wav aiff aif alac m4a mp3 ogg opus wv ape aac wma
);

my %DEFAULT_EXCLUDED_EXTS = map { $_ => 1 } qw(
    mkv avi ts m2ts vob mov wmv flv webm mpg mpeg m4v divx xvid rm rmvb 3gp
    iso img bin cue nfo sfv md5 sha1 log txt pdf doc docx
    jpg jpeg png gif bmp webp tiff svg ico thm
    zip rar 7z tar gz bz2 xz dmg exe dll
    db ds_store desktop ini tmp bak part crdownload
);

my $HAS_MD5;
sub _hashId {
    my ($str) = @_;
    $str = '' unless defined $str;
    if (!defined $HAS_MD5) {
        $HAS_MD5 = eval { require Digest::MD5; 1 } ? 1 : 0;
    }
    if ($HAS_MD5) {
        return Digest::MD5::md5_hex($str);
    }
    my ($h1, $h2) = (0x811c9dc5, 0x01000193);
    for my $b (unpack('C*', $str)) {
        $h1 = (($h1 ^ $b) * 16777619) & 0xffffffff;
        $h2 = (($h2 + $b * 31) * 2654435761) & 0xffffffff;
    }
    return sprintf('%08x%08x', $h1, $h2);
}

my $JSON_IMPL;
sub _jsonCodec {
    return $JSON_IMPL if $JSON_IMPL;
    if (eval { require JSON::XS; 1 }) {
        $JSON_IMPL = JSON::XS->new->utf8(1)->allow_nonref(1);
    } else {
        require JSON::PP;
        $JSON_IMPL = JSON::PP->new->utf8(1)->allow_nonref(1);
    }
    return $JSON_IMPL;
}

sub _encodeJson {
    my ($data) = @_;
    return _jsonCodec()->encode($data);
}

sub _decodeJson {
    my ($raw) = @_;
    return undef unless defined $raw && length($raw);
    return eval { _jsonCodec()->decode($raw) };
}

my $HAS_AUDIO_SCAN;
sub _hasAudioScan {
    return $HAS_AUDIO_SCAN if defined $HAS_AUDIO_SCAN;
    $HAS_AUDIO_SCAN = eval { require Audio::Scan; 1 } ? 1 : 0;
    return $HAS_AUDIO_SCAN;
}

my $LISTEN_SOCK;
my $ACTIVE_PORT = 9088;
my %HTTP_CLIENTS;
my $HTML_DIR;
my $WORKER_SCRIPT;
my $WORKER_PID;
my $WORKER_IN;
my $WORKER_OUT;
my $WORKER_SCANS = 0;
my $CHECKPOINT_COUNTER = 0;
my $DB_PATH;
my $DB;
my %TOOLS_CACHE;

my $SCAN_STATE = {
    running         => 0,
    stopping        => 0,
    phase           => 'idle',
    mode            => 'incremental',
    startedAt       => 0,
    finishedAt      => 0,
    totalShares     => 0,
    dirsScanned     => 0,
    filesSeen       => 0,
    audioQueued     => 0,
    filesProcessed  => 0,
    filesIndexed    => 0,
    filesUpdated    => 0,
    filesSkipped    => 0,
    filesRemoved    => 0,
    nonAudioSkipped => 0,
    quarantined     => 0,
    mp4PendingCount => 0,
    currentShare    => '',
    currentPath     => '',
    lastMessage     => 'Ready',
    error           => undef,
    dirQueue        => [],
    fileQueue       => [],
    seenAudioPaths  => {},
    pendingMp4      => [],
    shareStats      => {},
};

my $LAST_SCHED_SLOT = '';

sub getDisplayName {
    return 'PLUGIN_SMARTLIBRARYINDEXER';
}

sub initPlugin {
    my $class = shift;
    $class->SUPER::initPlugin(@_);

    $prefs->init({
        webPort             => 9088,
        shares              => [],
        lmsAutoScanDisabled => 1,
        autoScanEnabled     => 0,
        autoScanHours       => [ 2, 3 ],
        smartPreCheck       => 1,
        groupByFolder       => 1,
        extraExcludedExts   => [],
    });

    my $pluginDir = $class->_pluginDataFor('basedir');
    $HTML_DIR      = File::Spec->catdir($pluginDir, 'HTML', 'EN', 'plugins', 'SmartLibraryIndexer');
    $WORKER_SCRIPT = File::Spec->catfile($pluginDir, 'scanner_worker.pl');

    my $prefsDir = Slim::Utils::OSDetect::dirsFor('prefs') || $pluginDir;
    $DB_PATH = File::Spec->catfile($prefsDir, 'smartlibrary-indexer-db.json');

    _detectTools();
    _loadDb();
    _syncDefaultSharesFromLms();
    _applyLmsAutoScanSetting($prefs->get('lmsAutoScanDisabled'));

    if (main::WEBUI) {
        require Slim::Web::Pages;
        Slim::Web::Pages->addPageFunction('smartlibrary$', \&_handleLmsWebPage);
        Slim::Web::Pages->addPageFunction('smartlibrary-api.*', \&_handleLmsWebApi);
    }

    Slim::Control::Request::addDispatch(
        ['smartlibrary', 'status'],
        [0, 1, 0, \&_rpcStatus]
    );
    Slim::Control::Request::addDispatch(
        ['smartlibrary', 'albums', '_index', '_quantity'],
        [0, 1, 1, \&_rpcAlbums]
    );
    Slim::Control::Request::addDispatch(
        ['smartlibrary', 'tracks', '_index', '_quantity'],
        [0, 1, 1, \&_rpcTracks]
    );

    _startHttpServer($prefs->get('webPort') || 9088);
    Slim::Utils::Timers::setTimer($class, time() + 30, \&_schedulerTick);

    $log->info("SmartLibraryIndexer v1.0.1 initialized (Web Console port $ACTIVE_PORT)");
}

sub shutdownPlugin {
    Slim::Utils::Timers::killTimers(__PACKAGE__, \&_schedulerTick);
    Slim::Utils::Timers::killTimers(__PACKAGE__, \&_scanTick);
    _stopScanWorker();
    _stopHttpServer();
    _saveDb();
}

sub _detectTools {
    %TOOLS_CACHE = (
        metaflac => _findExecutable('metaflac'),
        ffmpeg   => _findExecutable('ffmpeg'),
        ffprobe  => _findExecutable('ffprobe'),
        mid3v2   => _findExecutable('mid3v2'),
        audioScan => _hasAudioScan(),
    );
}

sub _findExecutable {
    my ($bin) = @_;
    for my $dir (qw(/usr/local/bin /usr/bin /bin /opt/bin /usr/sbin /sbin), split(/:/, $ENV{PATH} || '')) {
        next unless $dir;
        my $candidate = File::Spec->catfile($dir, $bin);
        return $candidate if -x $candidate && !-d $candidate;
    }
    return '';
}

sub _defaultDb {
    return {
        version          => 1,
        updatedAt        => 0,
        lastScanAt       => 0,
        lastCheckAt      => 0,
        lastCheckNote    => 'Not checked yet',
        shares           => [],
        shareSnapshots   => {},
        mp4Decisions     => {},
        pendingMp4       => [],
        quarantinedFiles => {},
        tracks           => {},
        albums           => {},
    };
}

sub _loadDb {
    if ($DB_PATH && -f $DB_PATH) {
        if (open my $fh, '<:raw', $DB_PATH) {
            local $/;
            my $raw = <$fh>;
            close $fh;
            my $parsed = _decodeJson($raw);
            if ($parsed && ref($parsed) eq 'HASH') {
                $DB = { %{_defaultDb()}, %$parsed };
                $DB->{tracks}           ||= {};
                $DB->{albums}           ||= {};
                $DB->{shareSnapshots}   ||= {};
                $DB->{mp4Decisions}     ||= {};
                $DB->{pendingMp4}       ||= [];
                $DB->{quarantinedFiles} ||= {};
                $DB->{shares}           ||= [];
                return;
            }
        }
    }
    $DB = _defaultDb();
}

sub _saveDb {
    return 0 unless $DB_PATH && $DB;
    $DB->{updatedAt} = time();
    my $dir = dirname($DB_PATH);
    mkdir $dir unless -d $dir;
    my $tmp = "$DB_PATH.tmp.$$";
    my $ok = 0;
    if (open my $fh, '>:raw', $tmp) {
        print $fh _encodeJson($DB);
        close $fh;
        $ok = _safeMove($tmp, $DB_PATH) ? 1 : 0;
    }
    unlink $tmp if -f $tmp && !$ok;
    return $ok;
}

sub _deriveShareName {
    my ($path) = @_;
    return 'Music Share' unless defined $path && length($path);
    my $clean = $path;
    $clean =~ s{/+$}{};
    my $base = basename($clean);
    return $base if $base && $base !~ /^(mnt|media|shares|music|audio|storage)$/i;
    my @parts = grep { length($_) } split('/', $clean);
    return $parts[-1] || 'Music Share';
}

sub _syncDefaultSharesFromLms {
    my $savedShares = $prefs->get('shares');
    if (ref($savedShares) eq 'ARRAY' && @$savedShares) {
        $DB->{shares} = $savedShares;
        return;
    }

    my @discovered;
    my %seen;
    my $mediadirs = $serverPrefs->get('mediadirs');
    if (ref($mediadirs) eq 'ARRAY') {
        for my $dir (@$mediadirs) {
            next unless defined $dir && length($dir) && !$seen{$dir}++;
            push @discovered, {
                id      => _hashId($dir),
                name    => _deriveShareName($dir),
                path    => $dir,
                enabled => 1,
            };
        }
    }

    if (!@discovered) {
        for my $candidate (qw(/mnt/shares /mnt /media)) {
            next unless -d $candidate;
            if (opendir my $dh, $candidate) {
                while (my $entry = readdir($dh)) {
                    next if $entry =~ /^\./;
                    my $full = File::Spec->catdir($candidate, $entry);
                    next unless -d $full && !$seen{$full}++;
                    push @discovered, {
                        id      => _hashId($full),
                        name    => $entry,
                        path    => $full,
                        enabled => 1,
                    };
                }
                closedir $dh;
            }
        }
    }

    $prefs->set('shares', \@discovered);
    $DB->{shares} = \@discovered;
}

sub _getShares {
    my $s = $prefs->get('shares');
    if (ref($s) eq 'ARRAY') {
        return $s;
    }
    return $DB->{shares} || [];
}

sub _applyLmsAutoScanSetting {
    my ($disable) = @_;
    my $flag = $disable ? 1 : 0;
    $prefs->set('lmsAutoScanDisabled', $flag);
    if ($flag) {
        eval {
            $serverPrefs->set('autorescan', 0);
            $serverPrefs->set('autorescan_stat_interval', 0);
        };
    } else {
        eval {
            $serverPrefs->set('autorescan', 1);
            my $cur = $serverPrefs->get('autorescan_stat_interval') || 0;
            $serverPrefs->set('autorescan_stat_interval', $cur > 0 ? $cur : 10);
        };
    }
}

sub _getLmsAutoScanStatus {
    my $autorescan = eval { $serverPrefs->get('autorescan') } || 0;
    my $interval   = eval { $serverPrefs->get('autorescan_stat_interval') } || 0;
    my $mediadirs  = eval { $serverPrefs->get('mediadirs') } || [];
    return {
        disabledByPlugin => $prefs->get('lmsAutoScanDisabled') ? 1 : 0,
        lmsAutorescan    => $autorescan ? 1 : 0,
        lmsIntervalSec   => int($interval || 0),
        lmsMediadirs     => $mediadirs,
    };
}

sub _isPathInsideShare {
    my ($filePath) = @_;
    return 0 unless defined $filePath && length($filePath) && -f $filePath;
    my $realFile = eval { realpath($filePath) };
    return 0 unless $realFile;

    for my $share (@{ _getShares() }) {
        my $root = $share->{path} || next;
        my $realRoot = eval { realpath($root) } || next;
        $realRoot =~ s{/+$}{};
        return 1 if index($realFile, "$realRoot/") == 0 || $realFile eq $realRoot;
    }
    return 0;
}

sub _isExcludedExt {
    my ($ext) = @_;
    return 1 if $DEFAULT_EXCLUDED_EXTS{$ext};
    my $extra = $prefs->get('extraExcludedExts') || [];
    for my $e (@$extra) {
        my $clean = lc($e || '');
        $clean =~ s/^\.//;
        return 1 if $clean && $clean eq $ext;
    }
    return 0;
}

sub _statShareFingerprint {
    my ($rootPath) = @_;
    return {
        exists     => 0,
        totalDirs  => 0,
        totalFiles => 0,
        audioFiles => 0,
        mp4Files   => 0,
        topMtimes  => {},
        elapsedMs  => 0,
    } unless defined $rootPath && -d $rootPath;

    my $t0 = time();
    my @stack = ($rootPath);
    my $totalDirs  = 0;
    my $totalFiles = 0;
    my $audioFiles = 0;
    my $mp4Files   = 0;
    my %topMtimes;

    while (@stack) {
        my $dir = pop @stack;
        $totalDirs++;
        my $dh;
        next unless opendir($dh, $dir);
        my $dirEntryCount = 0;
        while (my $entry = readdir($dh)) {
            next if $entry eq '.' || $entry eq '..' || $entry eq '@eaDir' || $entry eq '#recycle' || $entry eq '.AppleDouble';
            next if substr($entry, 0, 2) eq '._';
            my $full = File::Spec->catfile($dir, $entry);
            $dirEntryCount++;
            if (-d $full) {
                next if -l $full;
                push @stack, $full;
                if ($dir eq $rootPath) {
                    my @st = stat($full);
                    $topMtimes{$entry} = int($st[9] || 0);
                }
            } elsif (-f $full) {
                $totalFiles++;
                if ($entry =~ /\.([a-z0-9]+)$/i) {
                    my $ext = lc($1);
                    if ($PURE_AUDIO_EXTS{$ext}) {
                        $audioFiles++;
                    } elsif ($ext eq 'mp4') {
                        $mp4Files++;
                    }
                }
            }
        }
        closedir($dh);
        if ($dir eq $rootPath) {
            my @rootSt = stat($rootPath);
            $topMtimes{'__root__'} = int($rootSt[9] || 0) . ':' . $dirEntryCount;
        }
    }

    return {
        exists     => 1,
        totalDirs  => $totalDirs,
        totalFiles => $totalFiles,
        audioFiles => $audioFiles,
        mp4Files   => $mp4Files,
        topMtimes  => \%topMtimes,
        elapsedMs  => int((time() - $t0) * 1000),
    };
}

sub _runSmartSharePreCheck {
    my ($autoTrigger) = @_;
    my $shares = _getShares();
    my @reports;
    my $anyChanged = 0;

    for my $share (@$shares) {
        next unless $share->{enabled};
        my $path = $share->{path} || next;
        my $name = $share->{name} || _deriveShareName($path);
        my $live = _statShareFingerprint($path);
        my $prev = $DB->{shareSnapshots}{$path};

        my $changed = 0;
        my $reason  = 'Up to date';
        if (!$live->{exists}) {
            $changed = 0;
            $reason  = 'Share path not currently mounted';
        } elsif (!$prev) {
            $changed = 1;
            $reason  = 'Initial snapshot missing (full/incremental index needed)';
        } else {
            my $dDelta = $live->{totalDirs} - ($prev->{totalDirs} || 0);
            my $fDelta = $live->{totalFiles} - ($prev->{totalFiles} || 0);
            my $aDelta = $live->{audioFiles} - ($prev->{audioFiles} || 0);
            my $mDelta = $live->{mp4Files} - ($prev->{mp4Files} || 0);

            my $topChanged = 0;
            my $prevTop = $prev->{topMtimes} || {};
            my $liveTop = $live->{topMtimes} || {};
            if (scalar(keys %$prevTop) != scalar(keys %$liveTop)) {
                $topChanged = 1;
            } else {
                for my $k (keys %$liveTop) {
                    if (($prevTop->{$k} // '') ne ($liveTop->{$k} // '')) {
                        $topChanged = 1;
                        last;
                    }
                }
            }

            if ($dDelta != 0 || $fDelta != 0 || $aDelta != 0 || $mDelta != 0 || $topChanged) {
                $changed = 1;
                $reason = sprintf(
                    'Changed (dirs %+d, files %+d, audio %+d, mp4 %+d)',
                    $dDelta, $fDelta, $aDelta, $mDelta
                );
            }
        }

        $anyChanged = 1 if $changed;
        push @reports, {
            name           => $name,
            path           => $path,
            exists         => $live->{exists},
            changed        => $changed,
            reason         => $reason,
            liveDirs       => $live->{totalDirs},
            liveFiles      => $live->{totalFiles},
            liveAudio      => $live->{audioFiles},
            liveMp4        => $live->{mp4Files},
            prevDirs       => $prev ? ($prev->{totalDirs} || 0) : 0,
            prevFiles      => $prev ? ($prev->{totalFiles} || 0) : 0,
            prevAudio      => $prev ? ($prev->{audioFiles} || 0) : 0,
            elapsedMs      => $live->{elapsedMs},
        };
    }

    $DB->{lastCheckAt}   = time();
    $DB->{lastCheckNote} = $anyChanged
        ? 'Changes detected across network shares'
        : 'All shares match saved inventory';
    _saveDb();

    my $triggeredScan = 0;
    if ($autoTrigger && $anyChanged && !$SCAN_STATE->{running}) {
        _startScan('incremental');
        $triggeredScan = 1;
    }

    return {
        ok            => 1,
        anyChanged    => $anyChanged ? 1 : 0,
        triggeredScan => $triggeredScan,
        checkedAt     => $DB->{lastCheckAt},
        shares        => \@reports,
    };
}

sub _probeMp4WithFfprobe {
    my ($filePath) = @_;
    my $ffprobe = $TOOLS_CACHE{ffprobe};
    return 'Unknown container (use Audio or Video button)' unless $ffprobe && -f $filePath;

    my $out = '';
    if (open my $fh, '-|', $ffprobe, '-v', 'quiet', '-show_entries', 'stream=codec_type,codec_name', '-of', 'default=noprint_wrappers=1', $filePath) {
        local $/;
        $out = <$fh> || '';
        close $fh;
    }

    my $hasVideo = ($out =~ /codec_type=video/i) ? 1 : 0;
    my $hasAudio = ($out =~ /codec_type=audio/i) ? 1 : 0;
    my @codecs = ($out =~ /codec_name=([^\s\r\n]+)/gi);
    my $codecText = @codecs ? join(', ', @codecs) : 'unknown';

    if ($hasVideo && $hasAudio) {
        return "Likely Video + Audio ($codecText)";
    } elsif ($hasAudio && !$hasVideo) {
        return "Audio-only MP4 ($codecText)";
    } elsif ($hasVideo) {
        return "Video-only MP4 ($codecText)";
    }
    return 'Container probe inconclusive';
}

sub _inferMetadataFromPath {
    my ($filePath, $sharePath) = @_;
    my $fileName = basename($filePath);
    $fileName =~ s/\.[^.]+$//;

    my $parentDir = basename(dirname($filePath)) || 'Unknown Album';
    my $grandDir  = basename(dirname(dirname($filePath))) || '';
    my $trackNum  = '';
    my $title     = $fileName;
    my $artist    = 'Unknown Artist';

    if ($title =~ /^(\d{1,3})\s*[-._\s]\s*(.+)$/) {
        $trackNum = int($1);
        $title    = $2;
    }
    if ($title =~ /^(.+?)\s+-\s+(.+)$/) {
        $artist = $1;
        $title  = $2;
    } elsif ($grandDir && $sharePath) {
        my $cleanShare = $sharePath;
        $cleanShare =~ s{/+$}{};
        my $grandFull = dirname(dirname($filePath));
        $grandFull =~ s{/+$}{};
        if ($grandFull ne $cleanShare && $grandDir !~ /^(mnt|shares|music|audio)$/i) {
            $artist = $grandDir;
        }
    }

    my $album = $parentDir;
    my $year  = '';
    if ($album =~ /^[\[(]?((?:19|20)\d{2})[\])]?\s*[-_]?\s*(.+)$/) {
        $year  = $1;
        $album = $2;
    } elsif ($album =~ /^(.+?)\s*[\[(]((?:19|20)\d{2})[\])]$/) {
        $album = $1;
        $year  = $2;
    }

    return {
        title    => $title,
        artist   => $artist,
        album    => $album,
        year     => $year,
        trackNum => $trackNum,
    };
}

sub _firstTag {
    my ($tags, @keys) = @_;
    return '' unless $tags && ref($tags) eq 'HASH';
    for my $k (@keys) {
        for my $cand ($k, uc($k), lc($k)) {
            next unless exists $tags->{$cand};
            my $v = $tags->{$cand};
            if (ref($v) eq 'ARRAY') {
                return $v->[0] if defined $v->[0] && length("$v->[0]");
            } elsif (defined $v && length("$v")) {
                return "$v";
            }
        }
    }
    return '';
}

sub _stopScanWorker {
    if ($WORKER_IN) {
        local $SIG{PIPE} = 'IGNORE';
        eval { print $WORKER_IN "QUIT\n"; close $WORKER_IN; };
        $WORKER_IN = undef;
    }
    if ($WORKER_OUT) {
        eval { close $WORKER_OUT; };
        $WORKER_OUT = undef;
    }
    if ($WORKER_PID) {
        my $pid = $WORKER_PID;
        $WORKER_PID = undef;
        my $reaped = waitpid($pid, WNOHANG);
        if ($reaped == 0) {
            kill('TERM', $pid);
            select(undef, undef, undef, 0.05);
            $reaped = waitpid($pid, WNOHANG);
            if ($reaped == 0) {
                kill('KILL', $pid);
                waitpid($pid, 0);
            }
        }
    }
    $WORKER_SCANS = 0;
}

sub _startScanWorker {
    _stopScanWorker();
    return 0 unless $WORKER_SCRIPT && -f $WORKER_SCRIPT;
    return 0 unless eval { require IPC::Open2; 1 };

    my $perlBin = ($^X && -x $^X) ? $^X : '/usr/bin/perl';
    my %seenInc;
    my @incArgs;
    for my $d (@INC) {
        next unless defined $d && !ref($d) && length($d) && -d $d;
        next if $seenInc{$d}++;
        push @incArgs, '-I', $d;
    }

    my ($outR, $inW);
    my $pid = eval { IPC::Open2::open2($outR, $inW, $perlBin, @incArgs, $WORKER_SCRIPT) };
    if ($@ || !$pid || !$outR || !$inW) {
        return 0;
    }

    my $old = select($inW);
    $| = 1;
    select($old);

    $WORKER_PID   = $pid;
    $WORKER_IN    = $inW;
    $WORKER_OUT   = $outR;
    $WORKER_SCANS = 0;
    return 1;
}

sub _recordQuarantine {
    my ($filePath, $shareName, $size, $mtime, $reason) = @_;
    $DB->{quarantinedFiles}{$filePath} = {
        filePath   => $filePath,
        fileName   => basename($filePath),
        shareName  => $shareName || 'Music Share',
        size       => int($size || 0),
        mtime      => int($mtime || 0),
        reason     => $reason || 'Audio::Scan worker crash',
        detectedAt => time(),
    };
    $SCAN_STATE->{quarantined}++;
}

sub _scanWithIsolatedWorker {
    my ($filePath, $shareName, $size, $mtime) = @_;

    my $q = $DB->{quarantinedFiles}{$filePath};
    if ($q && int($q->{size} || 0) == int($size || 0) && int($q->{mtime} || 0) == int($mtime || 0)) {
        return (undef, 'previously_quarantined');
    }

    return (undef, 'audio_scan_unavailable') unless _hasAudioScan() && $WORKER_SCRIPT && -f $WORKER_SCRIPT;

    if ($WORKER_PID && $WORKER_SCANS >= 2500) {
        _stopScanWorker();
    }
    if (!$WORKER_PID || !$WORKER_IN || !$WORKER_OUT) {
        return (undef, 'worker_spawn_failed') unless _startScanWorker();
    }

    my $hexPath = unpack('H*', $filePath);
    my $writeOk = 0;
    {
        local $SIG{PIPE} = 'IGNORE';
        $writeOk = eval { print $WORKER_IN "$hexPath\n" } ? 1 : 0;
    }
    if (!$writeOk) {
        _stopScanWorker();
        return (undef, 'worker_spawn_failed') unless _startScanWorker();
        local $SIG{PIPE} = 'IGNORE';
        $writeOk = eval { print $WORKER_IN "$hexPath\n" } ? 1 : 0;
        if (!$writeOk) {
            _stopScanWorker();
            return (undef, 'worker_pipe_failed');
        }
    }

    my $rin = '';
    vec($rin, fileno($WORKER_OUT), 1) = 1;
    my $nfound = select(my $rout = $rin, undef, undef, 8.0);
    if (!$nfound || $nfound <= 0) {
        _stopScanWorker();
        _recordQuarantine($filePath, $shareName, $size, $mtime, 'Timeout (>8s) inside Audio::Scan');
        return (undef, 'worker_timeout');
    }

    my $line = do {
        local $/ = "\n";
        <$WORKER_OUT>;
    };
    if (!defined $line) {
        # Child exited abnormally (SIGSEGV / SIGFPE / abort in Audio::Scan C parser)
        _stopScanWorker();
        _recordQuarantine($filePath, $shareName, $size, $mtime, 'Crashed Audio::Scan parser (corrupt header/tag) - isolated safely');
        return (undef, 'worker_crashed');
    }

    $WORKER_SCANS++;
    chomp $line;
    my $parsed = _decodeJson($line);
    if (!$parsed || ref($parsed) ne 'HASH') {
        return (undef, 'worker_bad_json');
    }
    if (!$parsed->{ok}) {
        return (undef, $parsed->{error} || 'scan_error');
    }
    return ($parsed, 'worker');
}

sub _readFlacPurePerl {
    my ($filePath, $fileSize) = @_;
    return undef unless open my $fh, '<:raw', $filePath;
    binmode($fh);

    my $head = '';
    read($fh, $head, 10);
    if (length($head) >= 10 && substr($head, 0, 3) eq 'ID3') {
        # Safely skip ID3v2 prefix if prepended to FLAC
        my @b = unpack('C4', substr($head, 6, 4));
        my $id3Size = (($b[0] & 0x7f) << 21) | (($b[1] & 0x7f) << 14) | (($b[2] & 0x7f) << 7) | ($b[3] & 0x7f);
        if ($id3Size > 0 && $id3Size < 16_777_216) {
            seek($fh, 10 + $id3Size, 0);
            read($fh, $head, 4);
        }
    }

    if (length($head) < 4 || substr($head, 0, 4) ne 'fLaC') {
        close $fh;
        return undef;
    }

    seek($fh, tell($fh) - (length($head) - 4), 0) if length($head) > 4;

    my %out = (
        sampleRate => 44100,
        sampleSize => 16,
        channels   => 2,
        duration   => 0,
        bitrate    => 0,
    );
    my %tags;

    for my $blockIdx (1 .. 64) {
        my $bh = '';
        last unless read($fh, $bh, 4) == 4;
        my ($b0, $l1, $l2, $l3) = unpack('C4', $bh);
        my $isLast = ($b0 & 0x80) ? 1 : 0;
        my $btype  = ($b0 & 0x7f);
        my $blen   = ($l1 << 16) | ($l2 << 8) | $l3;
        last if $blen < 0 || $blen > 4_194_304;

        if ($btype == 0 && $blen >= 34) {
            my $si = '';
            last unless read($fh, $si, 34) == 34;
            seek($fh, $blen - 34, 1) if $blen > 34;
            my @bytes = unpack('C18', substr($si, 0, 18));
            my $sr = ($bytes[10] << 12) | ($bytes[11] << 4) | (($bytes[12] >> 4) & 0x0f);
            my $ch = (($bytes[12] >> 1) & 0x07) + 1;
            my $bps = ((($bytes[12] & 0x01) << 4) | (($bytes[13] >> 4) & 0x0f)) + 1;
            my $hiSamp = ($bytes[13] & 0x0f);
            my $loSamp = ($bytes[14] << 24) | ($bytes[15] << 16) | ($bytes[16] << 8) | $bytes[17];
            my $totalSamples = ($hiSamp * 4294967296) + $loSamp;

            $out{sampleRate} = $sr if $sr > 0;
            $out{channels}   = $ch if $ch > 0 && $ch <= 8;
            $out{sampleSize} = $bps if $bps >= 4 && $bps <= 32;
            if ($sr > 0 && $totalSamples > 0) {
                my $dur = int($totalSamples / $sr);
                $out{duration} = $dur;
                if ($dur > 0 && $fileSize > 0) {
                    $out{bitrate} = int(($fileSize * 8) / ($dur * 1000));
                }
            }
        } elsif ($btype == 4 && $blen >= 8 && $blen <= 1_048_576) {
            my $vc = '';
            last unless read($fh, $vc, $blen) == $blen;
            my $pos = 0;
            if ($pos + 4 <= length($vc)) {
                my $vlen = unpack('V', substr($vc, $pos, 4));
                $pos += 4;
                if ($vlen >= 0 && $pos + $vlen + 4 <= length($vc)) {
                    $pos += $vlen;
                    my $count = unpack('V', substr($vc, $pos, 4));
                    $pos += 4;
                    $count = 256 if $count > 256;
                    for (1 .. $count) {
                        last if $pos + 4 > length($vc);
                        my $flen = unpack('V', substr($vc, $pos, 4));
                        $pos += 4;
                        last if $flen <= 0 || $flen > 65536 || $pos + $flen > length($vc);
                        my $entry = substr($vc, $pos, $flen);
                        $pos += $flen;
                        if ($entry =~ /^([^=]+)=(.*)$/s) {
                            my ($k, $v) = (uc($1), $2);
                            $v =~ s/[\x00-\x08\x0b\x0c\x0e-\x1f]//g;
                            $v =~ s/^\s+|\s+$//g;
                            $tags{$k} = $v if length($v) && !exists $tags{$k};
                        }
                    }
                }
            }
        } else {
            last unless seek($fh, $blen, 1);
        }

        last if $isLast;
    }

    close $fh;
    $out{title}       = $tags{TITLE} || '';
    $out{artist}      = $tags{ARTIST} || '';
    $out{album}       = $tags{ALBUM} || '';
    $out{albumArtist} = $tags{ALBUMARTIST} || $tags{'ALBUM ARTIST'} || '';
    $out{genre}       = $tags{GENRE} || '';
    $out{year}        = $tags{DATE} || $tags{YEAR} || '';
    $out{trackNum}    = $tags{TRACKNUMBER} || '';
    $out{compilation} = ($tags{COMPILATION} && $tags{COMPILATION} ne '0') ? 1 : 0;
    return \%out;
}

sub _readWithFfprobe {
    my ($filePath) = @_;
    my $ffprobe = $TOOLS_CACHE{ffprobe};
    return undef unless $ffprobe && -f $filePath;

    my $raw = '';
    if (open my $fh, '-|', $ffprobe, '-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', $filePath) {
        local $/;
        $raw = <$fh> || '';
        close $fh;
    }
    my $parsed = _decodeJson($raw);
    return undef unless $parsed && ref($parsed) eq 'HASH';

    my $fmt = $parsed->{format} || {};
    my $tags = $fmt->{tags} || {};
    my $audioStream;
    for my $s (@{ $parsed->{streams} || [] }) {
        if (($s->{codec_type} || '') eq 'audio') {
            $audioStream = $s;
            last;
        }
    }
    $audioStream ||= {};

    return {
        sampleRate  => int($audioStream->{sample_rate} || 44100),
        sampleSize  => int($audioStream->{bits_per_raw_sample} || $audioStream->{bits_per_sample} || 16),
        bitrate     => int(($fmt->{bit_rate} || $audioStream->{bit_rate} || 0) / 1000),
        duration    => int($fmt->{duration} || 0),
        channels    => int($audioStream->{channels} || 2),
        title       => _firstTag($tags, 'title', 'TITLE'),
        artist      => _firstTag($tags, 'artist', 'ARTIST'),
        album       => _firstTag($tags, 'album', 'ALBUM'),
        albumArtist => _firstTag($tags, 'album_artist', 'ALBUMARTIST', 'albumartist'),
        genre       => _firstTag($tags, 'genre', 'GENRE'),
        year        => _firstTag($tags, 'date', 'year', 'DATE'),
        trackNum    => _firstTag($tags, 'track', 'TRACKNUMBER'),
        compilation => (_firstTag($tags, 'compilation', 'COMPILATION') eq '1') ? 1 : 0,
    };
}

sub _readAudioFileRecord {
    my ($filePath, $shareName, $sharePath) = @_;
    my @st = stat($filePath);
    my $size  = int($st[7] || 0);
    my $mtime = int($st[9] || 0);

    my ($ext) = ($filePath =~ /\.([a-z0-9]+)$/i);
    $ext = lc($ext || 'audio');

    my $fallback = _inferMetadataFromPath($filePath, $sharePath);
    my $title       = '';
    my $artist      = '';
    my $album       = '';
    my $albumArtist = '';
    my $genre       = '';
    my $year        = '';
    my $trackNum    = '';
    my $compilation = 0;
    my $sampleRate  = 44100;
    my $sampleSize  = ($ext eq 'dsf' || $ext eq 'dff') ? 1 : 16;
    my $bitrate     = 0;
    my $duration    = 0;
    my $channels    = 2;
    my $quarantined = 0;

    my ($meta, $source) = _scanWithIsolatedWorker($filePath, $shareName, $size, $mtime);
    if (!$meta) {
        $quarantined = ($source eq 'worker_crashed' || $source eq 'worker_timeout' || $source eq 'previously_quarantined') ? 1 : 0;
        if ($ext eq 'flac') {
            $meta = _readFlacPurePerl($filePath, $size);
        }
        if (!$meta) {
            $meta = _readWithFfprobe($filePath);
        }
    }

    if ($meta && ref($meta) eq 'HASH') {
        $sampleRate  = int($meta->{sampleRate} || $sampleRate);
        $sampleSize  = int($meta->{sampleSize} || $sampleSize);
        $bitrate     = int($meta->{bitrate}    || 0);
        $duration    = int($meta->{duration}   || 0);
        $channels    = int($meta->{channels}   || 2);
        $title       = $meta->{title}       // '';
        $artist      = $meta->{artist}      // '';
        $album       = $meta->{album}       // '';
        $albumArtist = $meta->{albumArtist} // '';
        $genre       = $meta->{genre}       // '';
        $year        = $meta->{year}        // '';
        $trackNum    = $meta->{trackNum}    // '';
        $compilation = $meta->{compilation} ? 1 : 0;
    }

    $title       =~ s/^\s+|\s+$//g;
    $artist      =~ s/^\s+|\s+$//g;
    $album       =~ s/^\s+|\s+$//g;
    $albumArtist =~ s/^\s+|\s+$//g;
    $genre       =~ s/^\s+|\s+$//g;
    $year        =~ s/^(\d{4}).*$/$1/ if $year;
    $trackNum    =~ s/^(\d+).*$/$1/ if $trackNum;

    my $folderPath = dirname($filePath);
    my $folderName = basename($folderPath) || 'Music';

    my @issues;
    push @issues, 'audio_scan_crash' if $quarantined;
    push @issues, 'missing_title'    unless length($title);
    push @issues, 'missing_artist'   unless length($artist);
    push @issues, 'missing_album'    unless length($album);
    push @issues, 'missing_year'     unless length($year);

    $title    = $fallback->{title}    unless length($title);
    $artist   = $fallback->{artist}   unless length($artist);
    $album    = $folderName           unless length($album);
    $year     = $fallback->{year}     unless length($year);
    $trackNum = $fallback->{trackNum} unless length($trackNum);

    if ($bitrate <= 0 && $duration > 0 && $size > 0) {
        $bitrate = int(($size * 8) / ($duration * 1000));
    }

    my $groupByFolder = $prefs->get('groupByFolder') ? 1 : 0;
    my $albumKey = $groupByFolder
        ? _hashId($folderPath)
        : _hashId(lc($albumArtist || $artist) . '|' . lc($album));

    return {
        id          => _hashId($filePath),
        filePath    => $filePath,
        fileUrl     => 'file://' . $filePath,
        fileName    => basename($filePath),
        folderPath  => $folderPath,
        folderName  => $folderName,
        shareName   => $shareName,
        sharePath   => $sharePath,
        albumKey    => $albumKey,
        title       => $title,
        artist      => $artist,
        album       => $album,
        albumArtist => $albumArtist,
        genre       => $genre || 'Uncategorized',
        year        => $year || '',
        trackNum    => length($trackNum) ? int($trackNum) : 0,
        compilation => $compilation ? 1 : 0,
        quarantined => $quarantined ? 1 : 0,
        format      => uc($ext),
        sampleRate  => $sampleRate,
        sampleSize  => $sampleSize,
        bitrate     => $bitrate,
        duration    => $duration,
        channels    => $channels,
        size        => $size,
        mtime       => $mtime,
        issues      => \@issues,
    };
}

sub _rebuildAlbumIndex {
    my %albums;
    for my $path (keys %{ $DB->{tracks} }) {
        my $t = $DB->{tracks}{$path} || next;
        my $key = $t->{albumKey} || _hashId($t->{folderPath} || $path);

        my $entry = $albums{$key} ||= {
            albumKey      => $key,
            title         => $t->{album} || $t->{folderName} || 'Unknown Album',
            albumArtist   => $t->{albumArtist} || '',
            artistsMap    => {},
            shareName     => $t->{shareName} || 'Music Share',
            folderPath    => $t->{folderPath} || '',
            year          => $t->{year} || '',
            genre         => $t->{genre} || 'Uncategorized',
            trackCount    => 0,
            maxSampleRate => 0,
            maxSampleSize => 0,
            format        => $t->{format} || 'FLAC',
            issuesMap     => {},
        };

        $entry->{trackCount}++;
        $entry->{artistsMap}{ $t->{artist} || 'Unknown Artist' } = 1;
        $entry->{albumArtist} ||= $t->{albumArtist} if $t->{albumArtist};
        $entry->{year} ||= $t->{year} if $t->{year};
        if ($entry->{genre} eq 'Uncategorized' && $t->{genre} && $t->{genre} ne 'Uncategorized') {
            $entry->{genre} = $t->{genre};
        }
        if (($t->{sampleRate} || 0) >= $entry->{maxSampleRate}) {
            $entry->{maxSampleRate} = $t->{sampleRate} || 44100;
            $entry->{maxSampleSize} = $t->{sampleSize} || 16;
            $entry->{format}        = $t->{format} || 'FLAC';
        }
        for my $iss (@{ $t->{issues} || [] }) {
            $entry->{issuesMap}{$iss} = 1;
        }
    }

    my %final;
    for my $key (keys %albums) {
        my $a = $albums{$key};
        my @artists = sort keys %{ $a->{artistsMap} };
        my $mixed = scalar(@artists) > 1 && !$a->{albumArtist} ? 1 : 0;
        my @flags = sort keys %{ $a->{issuesMap} };
        push @flags, 'mixed_artists' if $mixed;

        my $displayArtist = $a->{albumArtist}
            || (scalar(@artists) > 1 ? 'Mixed Artists (' . scalar(@artists) . ')' : ($artists[0] || 'Unknown Artist'));

        my $srKhz = $a->{maxSampleRate} >= 1000000
            ? sprintf('DSD%.0f', $a->{maxSampleRate} / 44100)
            : sprintf('%.1f kHz', $a->{maxSampleRate} / 1000);
        my $bitLabel = $a->{maxSampleSize} == 1 ? '1-bit' : ($a->{maxSampleSize} || 16) . '-bit';

        $final{$key} = {
            albumKey      => $key,
            title         => $a->{title},
            albumArtist   => $displayArtist,
            rawAlbumArtist=> $a->{albumArtist},
            artistCount   => scalar(@artists),
            mixedArtists  => $mixed,
            shareName     => $a->{shareName},
            folderPath    => $a->{folderPath},
            year          => $a->{year},
            genre         => $a->{genre},
            trackCount    => $a->{trackCount},
            formatSummary => "$a->{format} · $bitLabel / $srKhz",
            hasIssues     => scalar(@flags) ? 1 : 0,
            issueFlags    => \@flags,
        };
    }

    $DB->{albums} = \%final;
}

sub _startScan {
    my ($mode) = @_;
    return 0 if $SCAN_STATE->{running};

    $mode = ($mode && $mode eq 'full') ? 'full' : 'incremental';
    if ($mode eq 'full') {
        $DB->{tracks} = {};
        $DB->{albums} = {};
    }

    my @dirQueue;
    my %shareStats;
    my $shares = _getShares();
    for my $share (@$shares) {
        next unless $share->{enabled};
        my $path = $share->{path} || next;
        next unless -d $path;
        my $name = $share->{name} || _deriveShareName($path);
        push @dirQueue, {
            dir       => $path,
            shareName => $name,
            sharePath => $path,
            isRoot    => 1,
        };
        $shareStats{$path} = {
            totalDirs  => 0,
            totalFiles => 0,
            audioFiles => 0,
            mp4Files   => 0,
            topMtimes  => {},
        };
    }

    if (!@dirQueue) {
        $SCAN_STATE->{lastMessage} = 'No mounted RW network shares configured to scan.';
        $SCAN_STATE->{error}       = 'Configure or mount at least one share path first.';
        return 0;
    }

    $CHECKPOINT_COUNTER = 0;

    %$SCAN_STATE = (
        running         => 1,
        stopping        => 0,
        phase           => 'discover',
        mode            => $mode,
        startedAt       => time(),
        finishedAt      => 0,
        totalShares     => scalar(@dirQueue),
        dirsScanned     => 0,
        filesSeen       => 0,
        audioQueued     => 0,
        filesProcessed  => 0,
        filesIndexed    => 0,
        filesUpdated    => 0,
        filesSkipped    => 0,
        filesRemoved    => 0,
        nonAudioSkipped => 0,
        quarantined     => 0,
        mp4PendingCount => 0,
        currentShare    => $dirQueue[0]{shareName},
        currentPath     => $dirQueue[0]{dir},
        lastMessage     => "Scanning shares ($mode mode)...",
        error           => undef,
        dirQueue        => \@dirQueue,
        fileQueue       => [],
        seenAudioPaths  => {},
        pendingMp4      => [],
        shareStats      => \%shareStats,
    );

    Slim::Utils::Timers::setTimer(__PACKAGE__, time() + 0.02, \&_scanTick);
    return 1;
}

sub _stopScan {
    return 0 unless $SCAN_STATE->{running};
    $SCAN_STATE->{stopping}    = 1;
    $SCAN_STATE->{running}     = 0;
    $SCAN_STATE->{phase}       = 'stopped';
    $SCAN_STATE->{finishedAt}  = time();
    $SCAN_STATE->{lastMessage} = 'Scan stopped manually by user.';
    $SCAN_STATE->{dirQueue}    = [];
    $SCAN_STATE->{fileQueue}   = [];
    Slim::Utils::Timers::killTimers(__PACKAGE__, \&_scanTick);
    _stopScanWorker();

    _rebuildAlbumIndex();
    $DB->{pendingMp4} = $SCAN_STATE->{pendingMp4} if @{ $SCAN_STATE->{pendingMp4} || [] };
    _saveDb();
    return 1;
}

sub _scanTick {
    return unless $SCAN_STATE->{running} && !$SCAN_STATE->{stopping};

    if ($SCAN_STATE->{phase} eq 'discover') {
        my $batchDirs = 0;
        while ($batchDirs < 8 && @{ $SCAN_STATE->{dirQueue} }) {
            $batchDirs++;
            my $item = pop @{ $SCAN_STATE->{dirQueue} };
            my $dir  = $item->{dir};
            my $shareName = $item->{shareName};
            my $sharePath = $item->{sharePath};
            my $ss = $SCAN_STATE->{shareStats}{$sharePath};

            $SCAN_STATE->{dirsScanned}++;
            $SCAN_STATE->{currentShare} = $shareName;
            $SCAN_STATE->{currentPath}  = $dir;
            $ss->{totalDirs}++ if $ss;

            my $dh;
            next unless opendir($dh, $dir);
            my $entryCount = 0;
            while (my $entry = readdir($dh)) {
                next if $entry eq '.' || $entry eq '..' || $entry eq '@eaDir' || $entry eq '#recycle' || $entry eq '.AppleDouble';
                next if substr($entry, 0, 2) eq '._';
                my $full = File::Spec->catfile($dir, $entry);
                $entryCount++;
                if (-d $full) {
                    next if -l $full;
                    push @{ $SCAN_STATE->{dirQueue} }, {
                        dir       => $full,
                        shareName => $shareName,
                        sharePath => $sharePath,
                        isRoot    => 0,
                    };
                    if ($item->{isRoot} && $ss) {
                        my @st = stat($full);
                        $ss->{topMtimes}{$entry} = int($st[9] || 0);
                    }
                } elsif (-f $full) {
                    $SCAN_STATE->{filesSeen}++;
                    $ss->{totalFiles}++ if $ss;
                    my ($ext) = ($entry =~ /\.([a-z0-9]+)$/i);
                    $ext = lc($ext || '');
                    if ($PURE_AUDIO_EXTS{$ext}) {
                        $ss->{audioFiles}++ if $ss;
                        $SCAN_STATE->{seenAudioPaths}{$full} = 1;
                        $SCAN_STATE->{audioQueued}++;
                        push @{ $SCAN_STATE->{fileQueue} }, {
                            filePath  => $full,
                            shareName => $shareName,
                            sharePath => $sharePath,
                        };
                    } elsif ($ext eq 'mp4') {
                        $ss->{mp4Files}++ if $ss;
                        my $decision = $DB->{mp4Decisions}{$full} || '';
                        if ($decision eq 'audio') {
                            $SCAN_STATE->{seenAudioPaths}{$full} = 1;
                            $SCAN_STATE->{audioQueued}++;
                            push @{ $SCAN_STATE->{fileQueue} }, {
                                filePath  => $full,
                                shareName => $shareName,
                                sharePath => $sharePath,
                            };
                        } elsif ($decision eq 'video') {
                            $SCAN_STATE->{nonAudioSkipped}++;
                        } else {
                            my @st = stat($full);
                            push @{ $SCAN_STATE->{pendingMp4} }, {
                                filePath  => $full,
                                fileName  => $entry,
                                folder    => basename($dir),
                                shareName => $shareName,
                                sharePath => $sharePath,
                                sizeBytes => int($st[7] || 0),
                                probeHint => _probeMp4WithFfprobe($full),
                            };
                            $SCAN_STATE->{mp4PendingCount} = scalar(@{ $SCAN_STATE->{pendingMp4} });
                        }
                    } else {
                        $SCAN_STATE->{nonAudioSkipped}++;
                    }
                }
            }
            closedir($dh);

            if ($item->{isRoot} && $ss) {
                my @rootSt = stat($dir);
                $ss->{topMtimes}{'__root__'} = int($rootSt[9] || 0) . ':' . $entryCount;
            }
        }

        if (!@{ $SCAN_STATE->{dirQueue} }) {
            $SCAN_STATE->{phase} = 'index';
            $SCAN_STATE->{lastMessage} = 'Reading audio metadata & building folder-clean albums...';
        }
        Slim::Utils::Timers::setTimer(__PACKAGE__, time() + 0.015, \&_scanTick);
        return;
    }

    if ($SCAN_STATE->{phase} eq 'index') {
        my $batchFiles = 0;
        while ($batchFiles < 15 && @{ $SCAN_STATE->{fileQueue} }) {
            $batchFiles++;
            my $f = pop @{ $SCAN_STATE->{fileQueue} };
            my $path = $f->{filePath};
            $SCAN_STATE->{filesProcessed}++;
            $SCAN_STATE->{currentShare} = $f->{shareName};
            $SCAN_STATE->{currentPath}  = $path;

            my @st = stat($path);
            my $size  = int($st[7] || 0);
            my $mtime = int($st[9] || 0);
            my $existing = $DB->{tracks}{$path};

            if ($SCAN_STATE->{mode} eq 'incremental' && $existing && ($existing->{mtime} || 0) == $mtime && ($existing->{size} || 0) == $size) {
                $SCAN_STATE->{filesSkipped}++;
                next;
            }

            my $record = _readAudioFileRecord($path, $f->{shareName}, $f->{sharePath});
            $DB->{tracks}{$path} = $record;
            if ($existing) {
                $SCAN_STATE->{filesUpdated}++;
            } else {
                $SCAN_STATE->{filesIndexed}++;
            }

            $CHECKPOINT_COUNTER++;
            if ($CHECKPOINT_COUNTER >= 2000) {
                $CHECKPOINT_COUNTER = 0;
                _rebuildAlbumIndex();
                _saveDb();
            }
        }

        if (!@{ $SCAN_STATE->{fileQueue} }) {
            _stopScanWorker();
            # Prune removed tracks no longer present on shares
            my $removed = 0;
            for my $oldPath (keys %{ $DB->{tracks} }) {
                next if $SCAN_STATE->{seenAudioPaths}{$oldPath};
                delete $DB->{tracks}{$oldPath};
                $removed++;
            }
            $SCAN_STATE->{filesRemoved} = $removed;

            for my $sharePath (keys %{ $SCAN_STATE->{shareStats} }) {
                $DB->{shareSnapshots}{$sharePath} = {
                    %{ $SCAN_STATE->{shareStats}{$sharePath} },
                    updatedAt => time(),
                };
            }

            # Merge newly discovered pending MP4 items without duplicating previously undecided ones
            my %seenPending;
            my @mergedMp4;
            for my $p (@{ $SCAN_STATE->{pendingMp4} || [] }) {
                next if $DB->{mp4Decisions}{ $p->{filePath} };
                next if $seenPending{ $p->{filePath} }++;
                push @mergedMp4, $p;
            }
            $DB->{pendingMp4} = \@mergedMp4;
            $DB->{lastScanAt} = time();

            _rebuildAlbumIndex();
            _saveDb();

            $SCAN_STATE->{running}    = 0;
            $SCAN_STATE->{phase}      = 'complete';
            $SCAN_STATE->{finishedAt} = time();
            my $pendingCount = scalar(@mergedMp4);
            $SCAN_STATE->{mp4PendingCount} = $pendingCount;
            $SCAN_STATE->{lastMessage} = $pendingCount > 0
                ? "Scan finished. $pendingCount .mp4 file(s) await Audio/Video confirmation."
                : sprintf('Scan complete: %d tracks in %d clean albums.', scalar(keys %{ $DB->{tracks} }), scalar(keys %{ $DB->{albums} }));
            return;
        }

        Slim::Utils::Timers::setTimer(__PACKAGE__, time() + 0.015, \&_scanTick);
    }
}

sub _schedulerTick {
    Slim::Utils::Timers::setTimer(__PACKAGE__, time() + 60, \&_schedulerTick);
    return unless $prefs->get('autoScanEnabled');
    return if $SCAN_STATE->{running};

    my $nowHour = int(strftime('%H', localtime()));
    my $slotKey = strftime('%Y-%m-%d-%H', localtime());
    return if $slotKey eq $LAST_SCHED_SLOT;

    my $hours = $prefs->get('autoScanHours') || [];
    my %allowed = map { int($_) => 1 } @$hours;
    return unless $allowed{$nowHour};

    $LAST_SCHED_SLOT = $slotKey;
    if ($prefs->get('smartPreCheck')) {
        _runSmartSharePreCheck(1);
    } else {
        _startScan('incremental');
    }
}

sub _writeTagsToFile {
    my ($filePath, $patch) = @_;
    return (0, 'File path is outside configured RW shares or does not exist')
        unless _isPathInsideShare($filePath);
    return (0, 'Target file is not writable (check RW share permissions)')
        unless -w $filePath;

    my ($ext) = ($filePath =~ /\.([a-z0-9]+)$/i);
    $ext = lc($ext || '');

    my %meta;
    $meta{TITLE}       = $patch->{title}       if defined $patch->{title};
    $meta{ARTIST}      = $patch->{artist}      if defined $patch->{artist};
    $meta{ALBUM}       = $patch->{album}       if defined $patch->{album};
    $meta{ALBUMARTIST} = $patch->{albumArtist} if defined $patch->{albumArtist};
    $meta{GENRE}       = $patch->{genre}       if defined $patch->{genre};
    $meta{DATE}        = $patch->{year}        if defined $patch->{year};
    $meta{TRACKNUMBER} = $patch->{trackNum}    if defined $patch->{trackNum} && $patch->{trackNum} ne '';
    $meta{COMPILATION} = ($patch->{compilation} ? '1' : '0') if defined $patch->{compilation};

    if ($ext eq 'flac' && $TOOLS_CACHE{metaflac}) {
        my @cmd = ($TOOLS_CACHE{metaflac});
        for my $tag (sort keys %meta) {
            push @cmd, "--remove-tag=$tag";
            push @cmd, "--set-tag=$tag=$meta{$tag}" if length("$meta{$tag}");
        }
        push @cmd, $filePath;
        my $rc = system(@cmd);
        return $rc == 0
            ? (1, 'Written directly to FLAC tags via metaflac')
            : (0, "metaflac exited with code $rc");
    }

    if ($ext eq 'mp3' && $TOOLS_CACHE{mid3v2}) {
        my @cmd = ($TOOLS_CACHE{mid3v2});
        push @cmd, '--song',   $meta{TITLE}       if defined $meta{TITLE};
        push @cmd, '--artist', $meta{ARTIST}      if defined $meta{ARTIST};
        push @cmd, '--album',  $meta{ALBUM}       if defined $meta{ALBUM};
        push @cmd, '--TPE2',   $meta{ALBUMARTIST} if defined $meta{ALBUMARTIST};
        push @cmd, '--genre',  $meta{GENRE}       if defined $meta{GENRE};
        push @cmd, '--year',   $meta{DATE}        if defined $meta{DATE};
        push @cmd, '--track',  $meta{TRACKNUMBER} if defined $meta{TRACKNUMBER};
        push @cmd, $filePath;
        my $rc = system(@cmd);
        return $rc == 0
            ? (1, 'Written directly to MP3 ID3 tags via mid3v2')
            : (0, "mid3v2 exited with code $rc");
    }

    if ($TOOLS_CACHE{ffmpeg}) {
        my $dir = dirname($filePath);
        my $tmp = File::Spec->catfile($dir, ".smarttag_tmp_$$.$ext");
        my @cmd = (
            $TOOLS_CACHE{ffmpeg}, '-y', '-v', 'error',
            '-i', $filePath,
            '-c', 'copy',
            '-map_metadata', '0',
        );
        my %ffmpegMap = (
            TITLE       => 'title',
            ARTIST      => 'artist',
            ALBUM       => 'album',
            ALBUMARTIST => 'album_artist',
            GENRE       => 'genre',
            DATE        => 'date',
            TRACKNUMBER => 'track',
            COMPILATION => 'compilation',
        );
        for my $k (sort keys %meta) {
            my $fk = $ffmpegMap{$k} || next;
            push @cmd, '-metadata', "$fk=$meta{$k}";
        }
        push @cmd, $tmp;
        my $rc = system(@cmd);
        if ($rc == 0 && -f $tmp && -s $tmp > 0) {
            if (_safeMove($tmp, $filePath)) {
                return (1, 'Written directly to audio file tags via ffmpeg');
            }
        }
        unlink $tmp if -f $tmp;
        return (0, "ffmpeg could not update .$ext tags cleanly");
    }

    return (0, 'Saved to Smart Library DB (install metaflac/ffmpeg for disk tag write)');
}

sub _buildStatusPayload {
    return {
        ok            => 1,
        version       => '1.0.1',
        webPort       => $ACTIVE_PORT,
        tools         => \%TOOLS_CACHE,
        lmsAutoScan   => _getLmsAutoScanStatus(),
        config        => {
            webPort             => $prefs->get('webPort') || 9088,
            shares              => _getShares(),
            lmsAutoScanDisabled => $prefs->get('lmsAutoScanDisabled') ? 1 : 0,
            autoScanEnabled     => $prefs->get('autoScanEnabled') ? 1 : 0,
            autoScanHours       => $prefs->get('autoScanHours') || [ 2, 3 ],
            smartPreCheck       => $prefs->get('smartPreCheck') ? 1 : 0,
            groupByFolder       => $prefs->get('groupByFolder') ? 1 : 0,
            extraExcludedExts   => $prefs->get('extraExcludedExts') || [],
        },
        dbSummary     => {
            totalTracks      => scalar(keys %{ $DB->{tracks} || {} }),
            totalAlbums      => scalar(keys %{ $DB->{albums} || {} }),
            pendingMp4       => scalar(@{ $DB->{pendingMp4} || [] }),
            mp4Decisions     => scalar(keys %{ $DB->{mp4Decisions} || {} }),
            quarantinedCount => scalar(keys %{ $DB->{quarantinedFiles} || {} }),
            lastScanAt       => $DB->{lastScanAt} || 0,
            lastCheckAt      => $DB->{lastCheckAt} || 0,
            lastCheckNote    => $DB->{lastCheckNote} || '',
            shareSnapshots   => $DB->{shareSnapshots} || {},
        },
        scan          => {
            running         => $SCAN_STATE->{running} ? 1 : 0,
            phase           => $SCAN_STATE->{phase},
            mode            => $SCAN_STATE->{mode},
            startedAt       => $SCAN_STATE->{startedAt},
            finishedAt      => $SCAN_STATE->{finishedAt},
            totalShares     => $SCAN_STATE->{totalShares},
            dirsScanned     => $SCAN_STATE->{dirsScanned},
            filesSeen       => $SCAN_STATE->{filesSeen},
            audioQueued     => $SCAN_STATE->{audioQueued},
            filesProcessed  => $SCAN_STATE->{filesProcessed},
            filesIndexed    => $SCAN_STATE->{filesIndexed},
            filesUpdated    => $SCAN_STATE->{filesUpdated},
            filesSkipped    => $SCAN_STATE->{filesSkipped},
            filesRemoved    => $SCAN_STATE->{filesRemoved},
            nonAudioSkipped => $SCAN_STATE->{nonAudioSkipped},
            quarantined     => $SCAN_STATE->{quarantined},
            mp4PendingCount => scalar(@{ $DB->{pendingMp4} || [] }),
            currentShare    => $SCAN_STATE->{currentShare},
            currentPath     => $SCAN_STATE->{currentPath},
            lastMessage     => $SCAN_STATE->{lastMessage},
            error           => $SCAN_STATE->{error},
        },
    };
}

sub _handleApiRoute {
    my ($method, $path, $query, $bodyRaw) = @_;
    my $payload = _decodeJson($bodyRaw);

    if ($method eq 'GET' && $path eq '/api/status') {
        return (200, 'application/json; charset=utf-8', _encodeJson(_buildStatusPayload()));
    }

    if ($method eq 'GET' && $path eq '/api/config') {
        return (200, 'application/json; charset=utf-8', _encodeJson(_buildStatusPayload()->{config}));
    }

    if ($method eq 'POST' && $path eq '/api/config') {
        return (400, 'application/json; charset=utf-8', _encodeJson({ ok => 0, error => 'Invalid JSON' }))
            unless $payload && ref($payload) eq 'HASH';

        if (ref($payload->{shares}) eq 'ARRAY') {
            my @cleanShares;
            for my $s (@{ $payload->{shares} }) {
                next unless ref($s) eq 'HASH' && defined $s->{path} && length($s->{path});
                my $p = $s->{path};
                $p =~ s/^\s+|\s+$//g;
                next unless length($p);
                push @cleanShares, {
                    id      => $s->{id} || _hashId($p),
                    name    => ($s->{name} && length($s->{name})) ? $s->{name} : _deriveShareName($p),
                    path    => $p,
                    enabled => $s->{enabled} ? 1 : 0,
                };
            }
            $prefs->set('shares', \@cleanShares);
            $DB->{shares} = \@cleanShares;
        }
        if (defined $payload->{autoScanEnabled}) {
            $prefs->set('autoScanEnabled', $payload->{autoScanEnabled} ? 1 : 0);
        }
        if (ref($payload->{autoScanHours}) eq 'ARRAY') {
            my @hrs = sort { $a <=> $b } grep { $_ >= 0 && $_ <= 23 } map { int($_) } @{ $payload->{autoScanHours} };
            $prefs->set('autoScanHours', \@hrs);
        }
        if (defined $payload->{smartPreCheck}) {
            $prefs->set('smartPreCheck', $payload->{smartPreCheck} ? 1 : 0);
        }
        if (defined $payload->{groupByFolder}) {
            $prefs->set('groupByFolder', $payload->{groupByFolder} ? 1 : 0);
        }
        if (ref($payload->{extraExcludedExts}) eq 'ARRAY') {
            $prefs->set('extraExcludedExts', $payload->{extraExcludedExts});
        }
        if (defined $payload->{lmsAutoScanDisabled}) {
            _applyLmsAutoScanSetting($payload->{lmsAutoScanDisabled} ? 1 : 0);
        }
        if (defined $payload->{webPort}) {
            my $p = int($payload->{webPort});
            if ($p >= 1024 && $p <= 65535 && $p != ($prefs->get('webPort') || 9088)) {
                $prefs->set('webPort', $p);
            }
        }
        _saveDb();
        return (200, 'application/json; charset=utf-8', _encodeJson(_buildStatusPayload()));
    }

    if ($method eq 'POST' && $path eq '/api/lms-autoscan') {
        my $disable = ($payload && defined $payload->{disable}) ? ($payload->{disable} ? 1 : 0) : 1;
        _applyLmsAutoScanSetting($disable);
        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok          => 1,
            lmsAutoScan => _getLmsAutoScanStatus(),
        }));
    }

    if ($method eq 'POST' && $path eq '/api/scan/smart-check') {
        my $autoTrigger = ($payload && $payload->{autoTrigger}) ? 1 : 0;
        my $res = _runSmartSharePreCheck($autoTrigger);
        return (200, 'application/json; charset=utf-8', _encodeJson($res));
    }

    if ($method eq 'POST' && $path eq '/api/scan/start') {
        my $mode = ($payload && $payload->{mode}) ? $payload->{mode} : 'incremental';
        my $ok = _startScan($mode);
        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok   => $ok,
            scan => _buildStatusPayload()->{scan},
        }));
    }

    if ($method eq 'POST' && $path eq '/api/scan/stop') {
        my $ok = _stopScan();
        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok   => $ok,
            scan => _buildStatusPayload()->{scan},
        }));
    }

    if ($method eq 'GET' && $path eq '/api/mp4/pending') {
        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok      => 1,
            pending => $DB->{pendingMp4} || [],
        }));
    }

    if ($method eq 'POST' && $path eq '/api/mp4/resolve') {
        my $decisions = ($payload && ref($payload->{decisions}) eq 'ARRAY') ? $payload->{decisions} : [];
        my %pendingMap = map { $_->{filePath} => $_ } @{ $DB->{pendingMp4} || [] };
        my $added = 0;
        my $excluded = 0;

        for my $d (@$decisions) {
            next unless ref($d) eq 'HASH' && defined $d->{filePath} && defined $d->{decision};
            my $fp = $d->{filePath};
            my $choice = $d->{decision} eq 'audio' ? 'audio' : 'video';
            next unless _isPathInsideShare($fp);

            $DB->{mp4Decisions}{$fp} = $choice;
            my $meta = delete $pendingMap{$fp};
            if ($choice eq 'audio') {
                my $shareName = $meta ? $meta->{shareName} : _deriveShareName(dirname($fp));
                my $sharePath = $meta ? $meta->{sharePath} : dirname($fp);
                my $rec = _readAudioFileRecord($fp, $shareName, $sharePath);
                $rec->{mp4Approved} = 1;
                $DB->{tracks}{$fp} = $rec;
                $added++;
            } else {
                delete $DB->{tracks}{$fp};
                $excluded++;
            }
        }

        $DB->{pendingMp4} = [ sort { $a->{filePath} cmp $b->{filePath} } values %pendingMap ];
        _rebuildAlbumIndex() if $added > 0 || $excluded > 0;
        _saveDb();

        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok             => 1,
            addedAudio     => $added,
            excludedVideo  => $excluded,
            remainingCount => scalar(@{ $DB->{pendingMp4} }),
        }));
    }

    if ($method eq 'GET' && $path eq '/api/albums') {
        my $q          = lc($query->{q} || '');
        my $share      = $query->{share} || '';
        my $issuesOnly = ($query->{issuesOnly} || '') eq '1' ? 1 : 0;
        my $offset     = int($query->{offset} || 0);
        my $limit      = int($query->{limit} || 120);
        $limit = 300 if $limit > 300;
        $limit = 10  if $limit < 1;

        my @all = sort { lc($a->{title}) cmp lc($b->{title}) } values %{ $DB->{albums} || {} };
        my @filtered;
        for my $a (@all) {
            next if $share && ($a->{shareName} || '') ne $share;
            next if $issuesOnly && !$a->{hasIssues};
            if ($q) {
                my $hay = lc(($a->{title} || '') . ' ' . ($a->{albumArtist} || '') . ' ' . ($a->{folderPath} || '') . ' ' . ($a->{genre} || ''));
                next unless index($hay, $q) >= 0;
            }
            push @filtered, $a;
        }
        my $total = scalar(@filtered);
        my $end   = $offset + $limit - 1;
        $end = $total - 1 if $end >= $total;
        my @slice = $offset < $total ? @filtered[$offset .. $end] : ();

        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok     => 1,
            total  => $total,
            offset => $offset,
            albums => \@slice,
        }));
    }

    if ($method eq 'GET' && $path eq '/api/album') {
        my $albumKey = $query->{albumKey} || '';
        my $album = $DB->{albums}{$albumKey};
        return (404, 'application/json; charset=utf-8', _encodeJson({ ok => 0, error => 'Album not found' }))
            unless $album;

        my @tracks = sort {
            ($a->{trackNum} || 9999) <=> ($b->{trackNum} || 9999) || lc($a->{fileName}) cmp lc($b->{fileName})
        } grep { ($_->{albumKey} || '') eq $albumKey } values %{ $DB->{tracks} || {} };

        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok     => 1,
            album  => $album,
            tracks => \@tracks,
        }));
    }

    if ($method eq 'POST' && $path eq '/api/tags/update') {
        return (400, 'application/json; charset=utf-8', _encodeJson({ ok => 0, error => 'Invalid JSON' }))
            unless $payload && ref($payload) eq 'HASH';

        my $targetPaths = [];
        if ($payload->{albumKey}) {
            my $ak = $payload->{albumKey};
            @$targetPaths = sort grep { ($DB->{tracks}{$_}{albumKey} || '') eq $ak } keys %{ $DB->{tracks} || {} };
        } elsif ($payload->{filePath}) {
            $targetPaths = [ $payload->{filePath} ];
        }

        return (400, 'application/json; charset=utf-8', _encodeJson({ ok => 0, error => 'No matching tracks found' }))
            unless @$targetPaths;

        my $tags = $payload->{tags} || {};
        my $writeToDisk = defined $payload->{writeToDisk} ? ($payload->{writeToDisk} ? 1 : 0) : 1;
        my $diskOk = 0;
        my $diskFail = 0;
        my $lastNote = 'Updated Smart Library DB';

        for my $fp (@$targetPaths) {
            my $rec = $DB->{tracks}{$fp} || next;
            my %patch;
            for my $k (qw(title artist album albumArtist genre year trackNum compilation)) {
                next unless exists $tags->{$k};
                $patch{$k} = $tags->{$k};
                $rec->{$k} = $k eq 'compilation' ? ($tags->{$k} ? 1 : 0) : $tags->{$k};
            }
            $rec->{genre} = 'Uncategorized' unless length($rec->{genre} || '');
            my @issues;
            push @issues, 'missing_title'  unless length($rec->{title} || '');
            push @issues, 'missing_artist' unless length($rec->{artist} || '');
            push @issues, 'missing_album'  unless length($rec->{album} || '');
            push @issues, 'missing_year'   unless length($rec->{year} || '');
            $rec->{issues} = \@issues;

            if ($writeToDisk) {
                my ($ok, $note) = _writeTagsToFile($fp, \%patch);
                $lastNote = $note;
                if ($ok) {
                    $diskOk++;
                    my @st = stat($fp);
                    $rec->{mtime} = int($st[9] || $rec->{mtime} || 0);
                    $rec->{size}  = int($st[7] || $rec->{size} || 0);
                } else {
                    $diskFail++;
                }
            }
        }

        _rebuildAlbumIndex();
        _saveDb();

        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok           => 1,
            updatedCount => scalar(@$targetPaths),
            diskOk       => $diskOk,
            diskFail     => $diskFail,
            note         => $lastNote,
        }));
    }

    if ($method eq 'GET' && $path eq '/api/quarantine') {
        my @items = sort { ($b->{detectedAt} || 0) <=> ($a->{detectedAt} || 0) }
            values %{ $DB->{quarantinedFiles} || {} };
        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok    => 1,
            items => \@items,
        }));
    }

    if ($method eq 'POST' && $path eq '/api/quarantine/clear') {
        if ($payload && $payload->{all}) {
            $DB->{quarantinedFiles} = {};
        } elsif ($payload && $payload->{filePath}) {
            delete $DB->{quarantinedFiles}{ $payload->{filePath} };
        }
        _saveDb();
        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok               => 1,
            quarantinedCount => scalar(keys %{ $DB->{quarantinedFiles} || {} }),
        }));
    }

    if ($method eq 'GET' && $path eq '/api/db/export') {
        return (200, 'application/json; charset=utf-8', _encodeJson({
            exportedAt => time(),
            version    => '1.0.1',
            config     => _buildStatusPayload()->{config},
            db         => $DB,
        }));
    }

    if ($method eq 'POST' && $path eq '/api/db/import') {
        return (400, 'application/json; charset=utf-8', _encodeJson({ ok => 0, error => 'Invalid backup JSON' }))
            unless $payload && ref($payload) eq 'HASH' && ref($payload->{db}) eq 'HASH';

        $DB = { %{_defaultDb()}, %{ $payload->{db} } };
        if (ref($payload->{config}) eq 'HASH' && ref($payload->{config}{shares}) eq 'ARRAY') {
            $prefs->set('shares', $payload->{config}{shares});
            $DB->{shares} = $payload->{config}{shares};
        }
        _rebuildAlbumIndex();
        _saveDb();
        return (200, 'application/json; charset=utf-8', _encodeJson({
            ok        => 1,
            dbSummary => _buildStatusPayload()->{dbSummary},
        }));
    }

    return (404, 'application/json; charset=utf-8', _encodeJson({ ok => 0, error => "Unknown API route: $path" }));
}

sub _readHtmlPage {
    my $htmlFile = File::Spec->catfile($HTML_DIR, 'index.html');
    if (-f $htmlFile && open my $fh, '<:raw', $htmlFile) {
        local $/;
        my $content = <$fh>;
        close $fh;
        return $content;
    }
    return '<!doctype html><html><body><h1>Smart Library Indexer HTML template missing</h1></body></html>';
}

sub _handleLmsWebPage {
    my ($client, $params) = @_;
    return Slim::Web::HTTP::filltemplatefile('plugins/SmartLibraryIndexer/index.html', $params);
}

sub _handleLmsWebApi {
    my ($client, $params, $prepareResponseForSending, $httpClient, $response) = @_;
    my $subPath = $params->{path} || '';
    $subPath =~ s{^/smartlibrary-api}{/api};
    my $method = $params->{request} ? $params->{request}->method : 'GET';
    my $body   = $params->{request} ? $params->{request}->content : '';
    my ($status, $ctype, $out) = _handleApiRoute($method, $subPath, $params, $body);
    $response->code($status);
    $response->header('Content-Type' => $ctype);
    $response->header('Cache-Control' => 'no-store');
    return \$out;
}

sub _startHttpServer {
    my ($port) = @_;
    _stopHttpServer();
    $ACTIVE_PORT = int($port || 9088);

    $LISTEN_SOCK = IO::Socket::INET->new(
        LocalAddr => '0.0.0.0',
        LocalPort => $ACTIVE_PORT,
        Proto     => 'tcp',
        Listen    => 20,
        ReuseAddr => 1,
        Blocking  => 0,
    );

    if (!$LISTEN_SOCK) {
        $log->warn("Could not bind SmartLibraryIndexer standalone port $ACTIVE_PORT: $!");
        return;
    }

    Slim::Networking::Select::addRead($LISTEN_SOCK, \&_onAcceptHttp);
}

sub _stopHttpServer {
    for my $fn (keys %HTTP_CLIENTS) {
        my $sock = $HTTP_CLIENTS{$fn}{sock};
        Slim::Networking::Select::removeRead($sock) if $sock;
        close $sock if $sock;
    }
    %HTTP_CLIENTS = ();

    if ($LISTEN_SOCK) {
        Slim::Networking::Select::removeRead($LISTEN_SOCK);
        close $LISTEN_SOCK;
        $LISTEN_SOCK = undef;
    }
}

sub _onAcceptHttp {
    my ($serverSock) = @_;
    my $client = $serverSock->accept() || return;
    $client->blocking(0);
    my $fn = fileno($client);
    $HTTP_CLIENTS{$fn} = {
        sock => $client,
        buf  => '',
    };
    Slim::Networking::Select::addRead($client, \&_onReadHttpClient);
}

sub _closeHttpClient {
    my ($sock) = @_;
    my $fn = fileno($sock);
    delete $HTTP_CLIENTS{$fn} if defined $fn;
    Slim::Networking::Select::removeRead($sock);
    close $sock;
}

sub _onReadHttpClient {
    my ($sock) = @_;
    my $fn = fileno($sock);
    my $state = $HTTP_CLIENTS{$fn};
    unless ($state) {
        _closeHttpClient($sock);
        return;
    }

    my $chunk = '';
    my $bytes = sysread($sock, $chunk, 65536);
    if (!defined $bytes || $bytes == 0) {
        _closeHttpClient($sock);
        return;
    }

    $state->{buf} .= $chunk;
    my $hdrEnd = index($state->{buf}, "\r\n\r\n");
    return if $hdrEnd < 0;

    my $headerBlock = substr($state->{buf}, 0, $hdrEnd);
    my $bodyPart    = substr($state->{buf}, $hdrEnd + 4);

    my @lines = split(/\r\n/, $headerBlock);
    my $reqLine = shift @lines || '';
    my ($method, $rawTarget) = ($reqLine =~ /^([A-Z]+)\s+(\S+)/);
    unless ($method && $rawTarget) {
        _sendHttpResponse($sock, 400, 'text/plain; charset=utf-8', 'Bad Request');
        return;
    }

    my $contentLength = 0;
    for my $h (@lines) {
        if ($h =~ /^Content-Length:\s*(\d+)/i) {
            $contentLength = int($1);
        }
    }
    return if length($bodyPart) < $contentLength;
    my $bodyRaw = substr($bodyPart, 0, $contentLength);

    my ($path, $qs) = split(/\?/, $rawTarget, 2);
    my %query;
    if (defined $qs && length($qs)) {
        for my $pair (split(/&/, $qs)) {
            my ($k, $v) = split(/=/, $pair, 2);
            next unless defined $k;
            $k =~ s/\+/ /g;
            $k =~ s/%([0-9A-Fa-f]{2})/chr(hex($1))/eg;
            $v = '' unless defined $v;
            $v =~ s/\+/ /g;
            $v =~ s/%([0-9A-Fa-f]{2})/chr(hex($1))/eg;
            $query{$k} = $v;
        }
    }

    if ($method eq 'OPTIONS') {
        _sendHttpResponse($sock, 204, 'text/plain; charset=utf-8', '');
        return;
    }

    if ($method eq 'GET' && ($path eq '/' || $path eq '/index.html')) {
        my $html = _readHtmlPage();
        _sendHttpResponse($sock, 200, 'text/html; charset=utf-8', $html);
        return;
    }

    if ($path =~ m{^/api/}) {
        my ($code, $ctype, $out) = _handleApiRoute($method, $path, \%query, $bodyRaw);
        my $extraHdr = ($path eq '/api/db/export')
            ? "Content-Disposition: attachment; filename=\"smartlibrary-backup.json\"\r\n"
            : '';
        _sendHttpResponse($sock, $code, $ctype, $out, $extraHdr);
        return;
    }

    _sendHttpResponse($sock, 404, 'text/plain; charset=utf-8', 'Not Found');
}

sub _sendHttpResponse {
    my ($sock, $code, $ctype, $body, $extraHdr) = @_;
    $body     = '' unless defined $body;
    $extraHdr = '' unless defined $extraHdr;
    if (utf8::is_utf8($body)) {
        utf8::encode($body);
    }
    my $reason = $code == 200 ? 'OK' : $code == 204 ? 'No Content' : $code == 404 ? 'Not Found' : $code == 400 ? 'Bad Request' : 'Error';
    my $len = length($body);
    my $hdr =
        "HTTP/1.1 $code $reason\r\n" .
        "Content-Type: $ctype\r\n" .
        "Content-Length: $len\r\n" .
        "Access-Control-Allow-Origin: *\r\n" .
        "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" .
        "Access-Control-Allow-Headers: Content-Type\r\n" .
        "Cache-Control: no-store\r\n" .
        $extraHdr .
        "Connection: close\r\n\r\n";

    $sock->blocking(1);
    print $sock $hdr . $body;
    _closeHttpClient($sock);
}

# JSON-RPC Endpoints for future Duffy Deck integration
sub _rpcStatus {
    my ($request) = @_;
    my $s = _buildStatusPayload();
    $request->addResult('version', $s->{version});
    $request->addResult('webPort', $s->{webPort});
    $request->addResult('totalTracks', $s->{dbSummary}{totalTracks});
    $request->addResult('totalAlbums', $s->{dbSummary}{totalAlbums});
    $request->addResult('pendingMp4', $s->{dbSummary}{pendingMp4});
    $request->addResult('running', $s->{scan}{running});
    $request->setStatusDone();
}

sub _rpcAlbums {
    my ($request) = @_;
    my $index    = int($request->getParam('_index') || 0);
    my $quantity = int($request->getParam('_quantity') || 100);
    my $search   = lc($request->getParam('search') || '');

    my @all = sort { lc($a->{title}) cmp lc($b->{title}) } values %{ $DB->{albums} || {} };
    if ($search) {
        @all = grep {
            index(lc(($_->{title} || '') . ' ' . ($_->{albumArtist} || '') . ' ' . ($_->{shareName} || '')), $search) >= 0
        } @all;
    }
    my $total = scalar(@all);
    my $end   = $index + $quantity - 1;
    $end = $total - 1 if $end >= $total;
    my @slice = $index < $total ? @all[$index .. $end] : ();

    $request->addResult('count', $total);
    $request->addResult('albums_loop', \@slice);
    $request->setStatusDone();
}

sub _rpcTracks {
    my ($request) = @_;
    my $index    = int($request->getParam('_index') || 0);
    my $quantity = int($request->getParam('_quantity') || 100);
    my $albumKey = $request->getParam('albumKey') || '';

    my @all = sort {
        ($a->{trackNum} || 9999) <=> ($b->{trackNum} || 9999) || lc($a->{fileName}) cmp lc($b->{fileName})
    } values %{ $DB->{tracks} || {} };
    if ($albumKey) {
        @all = grep { ($_->{albumKey} || '') eq $albumKey } @all;
    }
    my $total = scalar(@all);
    my $end   = $index + $quantity - 1;
    $end = $total - 1 if $end >= $total;
    my @slice = $index < $total ? @all[$index .. $end] : ();

    $request->addResult('count', $total);
    $request->addResult('tracks_loop', \@slice);
    $request->setStatusDone();
}

1;
