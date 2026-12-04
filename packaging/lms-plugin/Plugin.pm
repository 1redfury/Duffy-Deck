package Plugins::PhileDeck::Plugin;

use strict;
use base qw(Slim::Plugin::Base);

sub initPlugin {
    my $class = shift;
    $class->SUPER::initPlugin(@_);

    if ( main::WEBUI ) {
        require Slim::Web::Pages;
        Slim::Web::Pages->addPageFunction('philedeck', sub {
            my ($client, $params) = @_;
            return Slim::Web::HTTP::filltemplatefile('plugins/PhileDeck/redirect.html', $params);
        });
        Slim::Web::Pages->addPageFunction('PhileDeck', sub {
            my ($client, $params) = @_;
            return Slim::Web::HTTP::filltemplatefile('plugins/PhileDeck/redirect.html', $params);
        });
        Slim::Web::Pages->addPageFunction('duffydeck', sub {
            my ($client, $params) = @_;
            return Slim::Web::HTTP::filltemplatefile('plugins/PhileDeck/redirect.html', $params);
        });
        Slim::Web::Pages->addPageFunction('DuffyDeck', sub {
            my ($client, $params) = @_;
            return Slim::Web::HTTP::filltemplatefile('plugins/PhileDeck/redirect.html', $params);
        });
        Slim::Web::Pages->addPageFunction('legacy\\.html$', sub {
            my ($client, $params) = @_;
            return Slim::Web::HTTP::filltemplatefile('plugins/PhileDeck/legacy.html', $params);
        });
        Slim::Web::Pages->addPageFunction('duffydeck-legacy$', sub {
            my ($client, $params) = @_;
            return Slim::Web::HTTP::filltemplatefile('plugins/PhileDeck/legacy.html', $params);
        });
    }
}

sub getDisplayName {
    return 'PLUGIN_PHILEDECK';
}

1;
