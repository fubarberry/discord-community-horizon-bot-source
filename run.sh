#!/bin/bash
set -e

echo "Installing dependencies..."
npm install

echo "Building..."
npm run build

echo "Starting bot..."
node dist/index.js
