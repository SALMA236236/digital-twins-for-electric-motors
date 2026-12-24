"""Lance le backend (et sert le frontend) : python run.py"""
import threading, webbrowser
import uvicorn

if __name__ == "__main__":
    threading.Timer(1.5, lambda: webbrowser.open("http://localhost:8000")).start()
    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000)
