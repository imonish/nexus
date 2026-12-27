"""Spotify, optional (NX-902): play, pause and search through Spotify's own Web API.

It is the one part of Nexus that talks to a cloud service, so it is off until the owner
creates their own free Spotify app and signs in (scripts/setup/spotify_login.py). Only the words of
a music search and "play" or "pause" ever leave the hub.
"""

from hub.spotify.auth import SpotifyError, TokenFile
from hub.spotify.player import Spotify, Track

__all__ = ["Spotify", "SpotifyError", "TokenFile", "Track"]
