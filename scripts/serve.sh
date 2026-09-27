#!/bin/sh
# launchd wrapper: serve the RS Cables single-file build on 127.0.0.1:8944
cd "/Users/shivangkumarsinha/Desktop/freebuff projects/rs-cables" || exit 1
exec /usr/bin/python3 -m http.server 8944 --bind 127.0.0.1
