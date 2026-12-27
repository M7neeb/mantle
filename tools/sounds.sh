#!/bin/sh
# Turns a folder of WAV files into the small ones in public/sounds. Needs ffmpeg.
# sh tools/sounds.sh <folder>
set -e
in=$1 out=$(dirname "$0")/../public/sounds
mkdir -p "$out"
len() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
peak() { ffmpeg -hide_banner -i "$1" -af "$2volumedetect" -f null - 2>&1 | sed -n 's/.*max_volume: \(-\{0,1\}[0-9.]*\) dB.*/\1/p'; }
mp3() { ffmpeg -v error -y "$@"; }

# Single sounds: no silence in front, all equally loud, and a soft end.
for n in boom hit nuke crack quake launch splash chime nova swallow zap whoosh shield saucer storm siren fall collapse news twister blast_near blast_far shockwave glass debris rumble sonic impact; do
  cut="silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,"
  up=$(peak "$in/$n.wav" "$cut")
  l=$(len "$in/$n.wav")
  mp3 -i "$in/$n.wav" -af "${cut}volume=$(awk "BEGIN{print -1.5-($up)}")dB,areverse,afade=d=$(awk "BEGIN{print $l*0.14}"),areverse" -codec:a libmp3lame -b:a 128k "$out/$n.mp3"
done

# Loops: the end runs into the beginning over one second, and half a second is kept on both sides
# because MP3 files start and end a little off.
for n in laser freeze paint city fire wind space alarm hover beam; do
  l=$(len "$in/$n.wav") up=$(peak "$in/$n.wav" "")
  mp3 -i "$in/$n.wav" -filter_complex "[0]volume=$(awk "BEGIN{print -4-($up)}")dB,asplit=2[a][b];[a]atrim=1,asetpts=PTS-STARTPTS[body];[b]atrim=0:1,asetpts=PTS-STARTPTS[head];[body][head]acrossfade=d=1:c1=qsin:c2=qsin,asplit=3[x][y][z];[x]atrim=start=$(awk "BEGIN{print $l-1.5}"),asetpts=PTS-STARTPTS[pre];[z]atrim=0:0.5,asetpts=PTS-STARTPTS[post];[pre][y][post]concat=n=3:v=0:a=1" -codec:a libmp3lame -b:a 128k "$out/$n.mp3"
done

# Music: both pieces in one file, each fading into the other, so it can go round.
mp3 -i "$in/music1.wav" -i "$in/music2.wav" -filter_complex "[0]loudnorm=I=-20:TP=-2,aresample=48000[a];[1]loudnorm=I=-21:TP=-2,aresample=48000[b];[a][b]acrossfade=d=9[c];[c]afade=d=4,areverse,afade=d=8,areverse" -codec:a libmp3lame -b:a 96k "$out/music.mp3"
