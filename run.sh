#!/bin/bash
set -e

echo "Installing dependencies..."
npm install

echo "Building..."
npm run build

echo "Recording build revision..."
if git rev-parse HEAD >/dev/null 2>&1; then
  git rev-parse HEAD > dist/.build-revision
fi

echo "Starting bot..."
node dist/index.js
