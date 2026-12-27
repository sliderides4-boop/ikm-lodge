#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
python3 -m venv .venv-local
.venv-local/bin/python -m pip install -r requirements-local.txt
.venv-local/bin/python run_demo.py
