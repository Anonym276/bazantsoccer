#!/bin/bash
# Použití: ./sync-github.sh "popis změny"   (první spuštění projekt inicializuje a pošle na GitHub)
set -e
cd "$(dirname "$0")"
MSG="${1:-update $(date '+%Y-%m-%d %H:%M')}"
if [ ! -d .git ]; then
  git init
  git branch -M main
  git remote add origin https://github.com/Anonym276/bazantsoccer.git
fi
git add -A
git commit -m "$MSG" || echo "Nic nového ke commitu."
git push -u origin main
