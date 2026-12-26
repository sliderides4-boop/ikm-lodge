"""Local demo only. No database account or live reservations."""
import os, threading, webbrowser
import uvicorn
os.environ["LODGE_MODE"]="demo"
if __name__=="__main__":
    print("IKM Lodge local demo. Admin: admin@demo.local / demo-lodge-2026")
    print("Demo data is temporary. Press Ctrl+C to stop.")
    threading.Timer(1.7,lambda:webbrowser.open("http://127.0.0.1:8000")).start()
    uvicorn.run("src.local:app",host="127.0.0.1",port=8000)
