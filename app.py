import hashlib, hmac, secrets, sqlite3
from datetime import date
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, HTTPException, Request, Response, Depends
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE = Path(__file__).parent
DB = BASE / "lumen.db"

def db():
    con = sqlite3.connect(DB, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    try:
        with con:
            yield con
    finally:
        con.close()

with sqlite3.connect(DB) as c:
    c.executescript("""
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, salt BLOB, hash BLOB);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS tx(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id),
      type TEXT, title TEXT, category TEXT, date TEXT, cents INTEGER);
    """)

app = FastAPI()

class Login(BaseModel):
    email: str = Field(pattern=r"^\S+@\S+\.\S+$", max_length=200)
    password: str = Field(min_length=6, max_length=200)

class Register(Login):
    name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=200)

class Tx(BaseModel):
    type: Literal["income", "expense", "payable"]
    title: str = Field(min_length=1, max_length=120)
    category: str = Field(min_length=1, max_length=60)
    date: date
    amount: float = Field(gt=0, le=1_000_000_000)

def hashed(pw, salt):
    return hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)

def start(con, res, uid):
    token = secrets.token_urlsafe(32)
    con.execute("INSERT INTO sessions VALUES(?,?)", (token, uid))
    res.set_cookie("session", token, httponly=True, samesite="strict", max_age=604800)

def user(request: Request, con=Depends(db)):
    row = con.execute("SELECT u.id,u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE token=?",
                      (request.cookies.get("session"),)).fetchone()
    if not row:
        raise HTTPException(401, "Faça login")
    return row

@app.post("/api/register")
def register(d: Register, res: Response, con=Depends(db)):
    salt = secrets.token_bytes(16)
    try:
        cur = con.execute("INSERT INTO users(name,email,salt,hash) VALUES(?,?,?,?)",
                          (d.name, d.email.lower(), salt, hashed(d.password, salt)))
    except sqlite3.IntegrityError:
        raise HTTPException(409, "E-mail já cadastrado")
    start(con, res, cur.lastrowid)
    return {"ok": True}

@app.post("/api/login")
def login(d: Login, res: Response, con=Depends(db)):
    u = con.execute("SELECT * FROM users WHERE email=?", (d.email.lower(),)).fetchone()
    if not u or not hmac.compare_digest(u["hash"], hashed(d.password, u["salt"])):
        raise HTTPException(401, "E-mail ou senha incorretos")
    start(con, res, u["id"])
    return {"ok": True}

@app.post("/api/logout")
def logout(request: Request, res: Response, con=Depends(db)):
    con.execute("DELETE FROM sessions WHERE token=?", (request.cookies.get("session"),))
    res.delete_cookie("session")
    return {"ok": True}

@app.get("/api/transactions")
def list_tx(u=Depends(user), con=Depends(db)):
    rows = con.execute("SELECT * FROM tx WHERE user_id=? ORDER BY date DESC,id DESC", (u["id"],))
    return [{**{k: r[k] for k in ("id", "type", "title", "category", "date")}, "amount": r["cents"] / 100} for r in rows]

@app.post("/api/transactions", status_code=201)
def add_tx(d: Tx, u=Depends(user), con=Depends(db)):
    cur = con.execute("INSERT INTO tx(user_id,type,title,category,date,cents) VALUES(?,?,?,?,?,?)",
                      (u["id"], d.type, d.title, d.category, d.date.isoformat(), round(d.amount * 100)))
    return {"id": cur.lastrowid}

@app.delete("/api/transactions/{tx_id}")
def del_tx(tx_id: int, u=Depends(user), con=Depends(db)):
    if not con.execute("DELETE FROM tx WHERE id=? AND user_id=?", (tx_id, u["id"])).rowcount:
        raise HTTPException(404, "Não encontrado")
    return {"ok": True}

@app.middleware("http")
async def guard(request: Request, call_next):
    p = request.url.path
    if p == "/":
        return RedirectResponse("/landing-page/Inicio.html")
    if p.endswith(".html") and not p.startswith(("/auth/", "/landing-page/")):
        with sqlite3.connect(DB) as con:
            ok = con.execute("SELECT 1 FROM sessions WHERE token=?", (request.cookies.get("session"),)).fetchone()
        if not ok:
            return RedirectResponse("/auth/Auth.html")
    return await call_next(request)

app.mount("/", StaticFiles(directory=BASE / "web"), name="web")
