#!/usr/bin/env perl
use strict;
use warnings;

# Prevent Audio::Scan from allocating/parsing huge or malformed cover art blobs and MD5s
$ENV{AUDIO_SCAN_NO_ARTWORK} = 1;
$ENV{AUDIO_SCAN_NO_MD5}     = 1;

$| = 1;

my $JSON_IMPL;
if (eval { require JSON::XS; 1 }) {
    $JSON_IMPL = JSON::XS->new->ascii(1)->allow_nonref(1);
} elsif (eval { require JSON::PP; 1 }) {
    $JSON_IMPL = JSON::PP->new->ascii(1)->allow_nonref(1);
}

my $HAS_AUDIO_SCAN = eval { require Audio::Scan; 1 } ? 1 : 0;

sub _firstTag {
    my ($tags, @keys) = @_;
    return '' unless $tags && ref($tags) eq 'HASH';
    for my $k (@keys) {
        for my $cand ($k, uc($k), lc($k)) {
            next unless exists $tags->{$cand};
            my $v = $tags->{$cand};
            if (ref($v) eq 'ARRAY') {
                return "$v->[0]" if defined $v->[0] && !ref($v->[0]) && length("$v->[0]");
            } elsif (defined $v && !ref($v) && length("$v")) {
                return "$v";
            }
        }
    }
    return '';
}

sub _cleanStr {
    my ($s) = @_;
    return '' unless defined $s;
    $s =~ s/[\x00-\x08\x0b\x0c\x0e-\x1f]//g;
    $s =~ s/^\s+|\s+$//g;
    return $s;
}

local $/ = "\n";
while (my $line = <STDIN>) {
    chomp $line;
    $line =~ s/\r$//;
    last if $line eq 'QUIT' || $line eq '';

    my $filePath = pack('H*', $line);
    my %res = (ok => 0);

    if (!$HAS_AUDIO_SCAN) {
        $res{error} = 'Audio::Scan unavailable';
    } elsif (!-f $filePath) {
        $res{error} = 'File missing';
    } else {
        my ($ext) = ($filePath =~ /\.([a-z0-9]+)$/i);
        $ext = lc($ext || 'audio');

        my $scan = eval { Audio::Scan->scan($filePath) };
        if ($@ || !$scan || ref($scan) ne 'HASH') {
            $res{error} = $@ ? "$@" : 'Audio::Scan returned empty';
        } else {
            my $info = $scan->{info} || {};
            my $tags = $scan->{tags} || {};

            my $sr = int($info->{samplerate} || 44100);
            my $ss = int($info->{bits_per_sample} || ($ext eq 'dsf' || $ext eq 'dff' ? 1 : 16));
            my $brRaw = int($info->{bitrate} || 0);
            my $br = $brRaw >= 4000 ? int($brRaw / 1000) : $brRaw;
            my $dur = int(($info->{song_length_ms} || 0) / 1000);
            my $ch = int($info->{channels} || 2);

            my $compRaw = _firstTag($tags, 'COMPILATION', 'TCMP', 'CPIL');
            %res = (
                ok          => 1,
                sampleRate  => $sr,
                sampleSize  => $ss,
                bitrate     => $br,
                duration    => $dur,
                channels    => $ch,
                title       => _cleanStr(_firstTag($tags, 'TITLE', 'TIT2', 'NAM', "\xa9nam")),
                artist      => _cleanStr(_firstTag($tags, 'ARTIST', 'TPE1', 'ART', "\xa9ART")),
                album       => _cleanStr(_firstTag($tags, 'ALBUM', 'TALB', 'ALB', "\xa9alb")),
                albumArtist => _cleanStr(_firstTag($tags, 'ALBUMARTIST', 'ALBUM ARTIST', 'TPE2', 'aART')),
                genre       => _cleanStr(_firstTag($tags, 'GENRE', 'TCON', 'GEN', "\xa9gen")),
                year        => _cleanStr(_firstTag($tags, 'DATE', 'YEAR', 'TDRC', 'TYER', 'DAY', "\xa9day")),
                trackNum    => _cleanStr(_firstTag($tags, 'TRACKNUMBER', 'TRCK', 'TRKN')),
                compilation => ($compRaw && $compRaw ne '0') ? 1 : 0,
            );
        }
    }

    my $out = eval { $JSON_IMPL->encode(\%res) };
    if (!$out) {
        $out = '{"ok":0,"error":"JSON encode failure"}';
    }
    print STDOUT "$out\n";
}

exit 0;
