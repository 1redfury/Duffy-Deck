package Plugins::RadioParadiseStreams::Plugin;

use strict;
use base qw(Slim::Plugin::OPMLBased);

use Slim::Utils::Log;

my $log = Slim::Utils::Log->addLogCategory({
    category     => 'plugin.radioparadisestreams',
    defaultLevel => 'INFO',
});

my $RP_ICON = 'https://radioparadise.com/favicon-96x96.png';

sub initPlugin {
    my $class = shift;

    $class->SUPER::initPlugin(
        feed   => \&handleFeed,
        tag    => 'rpstreams',
        menu   => 'radios',
        is_app => 1,
        weight => 35,
    );

    return;
}

sub getDisplayName {
    return 'PLUGIN_RADIOPARADISESTREAMS';
}

sub _makeChannelStreams {
    my ($label, $prefix, $opts) = @_;
    my $list = [];

    push @$list, {
        name  => "$label - FLAC + Metadata (Lossless)",
        type  => 'audio',
        url   => $prefix ? "http://stream.radioparadise.com/${prefix}-flacm" : 'http://stream.radioparadise.com/flacm',
        image => $RP_ICON,
    };

    push @$list, {
        name  => "$label - FLAC (Pure Lossless, No Metadata)",
        type  => 'audio',
        url   => $prefix ? "http://stream.radioparadise.com/${prefix}-flac" : 'http://stream.radioparadise.com/flac',
        image => $RP_ICON,
    };

    unless ($opts && $opts->{no_aac320}) {
        push @$list, {
            name  => "$label - AAC 320 kbps",
            type  => 'audio',
            url   => $prefix ? "http://stream.radioparadise.com/${prefix}-320" : 'http://stream.radioparadise.com/aac-320',
            image => $RP_ICON,
        };
    }

    push @$list, {
        name  => "$label - MP3 192 kbps",
        type  => 'audio',
        url   => $prefix ? "http://stream.radioparadise.com/${prefix}-192" : 'http://stream.radioparadise.com/mp3-192',
        image => $RP_ICON,
    };

    push @$list, {
        name  => "$label - AAC 128 kbps",
        type  => 'audio',
        url   => $prefix ? "http://stream.radioparadise.com/${prefix}-128" : 'http://stream.radioparadise.com/aac-128',
        image => $RP_ICON,
    };

    unless ($opts && $opts->{no_aac64}) {
        push @$list, {
            name  => "$label - AAC 64 kbps",
            type  => 'audio',
            url   => $prefix ? "http://stream.radioparadise.com/${prefix}-64" : 'http://stream.radioparadise.com/aac-64',
            image => $RP_ICON,
        };
    }

    return $list;
}

sub handleFeed {
    my ($client, $cb, $args) = @_;

    my $items = [
        {
            name  => 'FLAC + Metadata - All Channels',
            type  => 'link',
            image => $RP_ICON,
            items => [
                {
                    name  => 'Main Mix - FLAC + Metadata',
                    type  => 'audio',
                    url   => 'http://stream.radioparadise.com/flacm',
                    image => $RP_ICON,
                },
                {
                    name  => 'Mellow Mix - FLAC + Metadata',
                    type  => 'audio',
                    url   => 'http://stream.radioparadise.com/mellow-flacm',
                    image => $RP_ICON,
                },
                {
                    name  => 'Rock Mix - FLAC + Metadata',
                    type  => 'audio',
                    url   => 'http://stream.radioparadise.com/rock-flacm',
                    image => $RP_ICON,
                },
                {
                    name  => 'Global Mix - FLAC + Metadata',
                    type  => 'audio',
                    url   => 'http://stream.radioparadise.com/global-flacm',
                    image => $RP_ICON,
                },
                {
                    name  => 'Radio 2050 - FLAC + Metadata',
                    type  => 'audio',
                    url   => 'http://stream.radioparadise.com/radio2050-flacm',
                    image => $RP_ICON,
                },
                {
                    name  => 'Serenity - FLAC + Metadata',
                    type  => 'audio',
                    url   => 'http://stream.radioparadise.com/serenity-flacm',
                    image => $RP_ICON,
                },
            ],
        },
        {
            name  => 'Main Mix (Select Stream Format)',
            type  => 'link',
            image => $RP_ICON,
            items => _makeChannelStreams('Main Mix', ''),
        },
        {
            name  => 'Mellow Mix (Select Stream Format)',
            type  => 'link',
            image => $RP_ICON,
            items => _makeChannelStreams('Mellow Mix', 'mellow'),
        },
        {
            name  => 'Rock Mix (Select Stream Format)',
            type  => 'link',
            image => $RP_ICON,
            items => _makeChannelStreams('Rock Mix', 'rock'),
        },
        {
            name  => 'Global Mix (Select Stream Format)',
            type  => 'link',
            image => $RP_ICON,
            items => _makeChannelStreams('Global Mix', 'global'),
        },
        {
            name  => 'Radio 2050 (Select Stream Format)',
            type  => 'link',
            image => $RP_ICON,
            items => _makeChannelStreams('Radio 2050', 'radio2050', { no_aac64 => 1 }),
        },
        {
            name  => 'Serenity (Select Stream Format)',
            type  => 'link',
            image => $RP_ICON,
            items => _makeChannelStreams('Serenity', 'serenity', { no_aac64 => 1 }),
        },
    ];

    $cb->({
        items => $items,
    });
}

1;
