"""Local-only entrypoint with prebuilt static frontend."""
from pathlib import Path
from fastapi.staticfiles import StaticFiles
from .main import app
app.mount("/",StaticFiles(directory=Path(__file__).resolve().parent.parent/"frontend"/"dist",html=True),name="frontend")
