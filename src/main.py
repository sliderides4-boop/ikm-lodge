"""IKM Lodge: portable FastAPI service, Supabase production store."""
import os, re, json, secrets, hmac, asyncio, hashlib, base64
from datetime import date, datetime, timezone, timedelta
from typing import Literal
from uuid import UUID, uuid4
from fastapi import FastAPI, HTTPException, Request, Header
from fastapi.responses import JSONResponse, Response
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, field_validator, model_validator

app = FastAPI(title="IKM Lodge API", version="1.4.0", docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    return JSONResponse({"detail":[{"loc":list(e["loc"]),"msg":e["msg"]} for e in exc.errors()]},422)

def today():
    return datetime.now(timezone(timedelta(hours=2))).date()
def error(status, message): raise HTTPException(status, message)
def config(request, key, default=""):
    env = request.scope.get("env")
    if env is not None:
        try:
            value = getattr(env, key)
            if value is not None: return str(value)
        except AttributeError: pass
        return default
    return os.getenv(key, default)
def demo(request):
    return request.scope.get("env") is None and config(request,"LODGE_MODE") == "demo"
def email_valid(v):
    v = v.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", v): raise ValueError("Enter a valid email address")
    return v

class Room(BaseModel):
    number: str = Field(min_length=1,max_length=18)
    name: str = Field(min_length=2,max_length=80)
    kind: Literal["Standard","Deluxe","Suite","Family"]
    description: str = Field(min_length=3,max_length=900)
    capacity: int = Field(ge=1,le=12)
    beds: str = Field(min_length=1,max_length=80)
    ensuite: bool = True
    rate_cents: int = Field(ge=100,le=1000000)
    amenities: list[str] = Field(default_factory=list,max_length=16)
    active: bool = True
    image_url: str = Field(default="",max_length=500)
    photo_urls: list[str] = Field(default_factory=list,max_length=5)
    tour_model_id: str = Field(default="",max_length=32)
    @field_validator("number","name","description","beds")
    @classmethod
    def trim(cls,v):
        if not v.strip(): raise ValueError("Cannot be blank")
        return v.strip()
    @field_validator("image_url")
    @classmethod
    def image(cls,v):
        if v and not (re.match(r"^https://[^\s]+$",v) or re.fullmatch(r"/api/demo/photo/[0-9a-f]{32}\.jpg",v)): raise ValueError("Use a photo uploaded from your device or an HTTPS URL")
        return v
    @field_validator("photo_urls")
    @classmethod
    def photos(cls,v):
        if any(len(x)>500 or not (re.match(r"^https://[^\s]+$",x) or re.fullmatch(r"/api/demo/photo/[0-9a-f]{32}\.jpg",x)) for x in v):
            raise ValueError("Invalid room photo URL")
        return list(dict.fromkeys(v))
    @field_validator("tour_model_id")
    @classmethod
    def tour_id(cls,v):
        v=v.strip().lower()
        if v and not re.fullmatch(r"[0-9a-f]{32}",v): raise ValueError("Enter a valid Sketchfab model ID")
        return v
    @field_validator("amenities")
    @classmethod
    def amenity(cls,v):
        return list(dict.fromkeys(x.strip()[:50] for x in v if x.strip()))

class Stay(BaseModel):
    check_in: date
    check_out: date
    guests: int = Field(ge=1,le=12)
    @model_validator(mode="after")
    def dates(self):
        if self.check_in < today(): raise ValueError("Check-in cannot be in the past")
        if not 1 <= (self.check_out-self.check_in).days <= 60: raise ValueError("Select a stay of 1–60 nights")
        return self

class Booking(Stay):
    room_id: UUID
    request_id: UUID
    guest_name: str = Field(min_length=2,max_length=100)
    guest_email: str = Field(min_length=5,max_length=254)
    guest_phone: str = Field(min_length=7,max_length=40)
    special_requests: str = Field(default="",max_length=500)
    @field_validator("guest_email")
    @classmethod
    def email(cls,v): return email_valid(v)
    @field_validator("guest_name","guest_phone")
    @classmethod
    def nonempty(cls,v):
        if not v.strip(): raise ValueError("Required")
        return v.strip()

class GoogleExchange(BaseModel):
    code: str = Field(min_length=1,max_length=2048)

class Lookup(BaseModel):
    reference: str = Field(min_length=12,max_length=40)
    email: str = Field(min_length=5,max_length=254)
    @field_validator("email")
    @classmethod
    def email_check(cls,v): return email_valid(v)
class Login(BaseModel):
    email: str = Field(min_length=5,max_length=254)
    password: str = Field(min_length=8,max_length=200)
class CustomerSignup(Login):
    name: str = Field(min_length=2,max_length=100)
    @field_validator("email")
    @classmethod
    def valid(cls,v):return email_valid(v)
    @field_validator("name")
    @classmethod
    def name_clean(cls,v):
        if len(v.strip())<2:raise ValueError("Enter your name")
        return v.strip()
class CustomerEmail(BaseModel):
    email: str=Field(min_length=5,max_length=254)
    @field_validator("email")
    @classmethod
    def valid(cls,v):return email_valid(v)
class CustomerPassword(BaseModel):
    password:str=Field(min_length=8,max_length=200)
class ClaimBooking(BaseModel):
    reference:str=Field(min_length=12,max_length=40)
class UpdateBooking(BaseModel):
    status: Literal["confirmed","checked_in","checked_out","cancelled"] | None = None
    payment_status: Literal["unpaid","paid","refunded"] | None = None
class Chat(BaseModel):
    message: str = Field(min_length=1,max_length=500)

DEMO_ROOMS=[
  dict(number="01",name="The Acacia Room",kind="Standard",description="A restful retreat with a queen bed, warm timber finishes and a private bathroom.",capacity=2,beds="1 queen bed",ensuite=True,rate_cents=5500,amenities=["Wi-Fi","Breakfast","Garden view"],active=True,image_url=""),
  dict(number="02",name="The Baobab Suite",kind="Suite",description="An airy suite with a king bed, private sitting area and beautiful natural light.",capacity=2,beds="1 king bed",ensuite=True,rate_cents=9500,amenities=["Wi-Fi","Breakfast","Private lounge","Air conditioning"],active=True,image_url=""),
  dict(number="03",name="The Marula Family Room",kind="Family",description="Space to unwind together with a king bed and two single beds, ideal for families.",capacity=4,beds="1 king + 2 singles",ensuite=True,rate_cents=11500,amenities=["Wi-Fi","Breakfast","Garden view","Air conditioning"],active=True,image_url=""),
  dict(number="04",name="The Sunset Deluxe",kind="Deluxe",description="An inviting deluxe room with soft neutral textures and a generous rain shower.",capacity=2,beds="1 queen bed",ensuite=True,rate_cents=7500,amenities=["Wi-Fi","Breakfast","Air conditioning"],active=True,image_url="")
]
class DemoStore:
    def __init__(self):
        self.rooms=[dict(r,id=str(uuid4())) for r in DEMO_ROOMS]
        self.bookings=[]
        self.sessions={}
        self.customer_accounts={}
        self.customer_sessions={}
        self.customer_refresh={}
        self.photos={}
        self.lock=asyncio.Lock()
    async def all_rooms(self): return self.rooms[:]
    async def availability(self,p):
        return [r for r in self.rooms if r["active"] and r["capacity"]>=p.guests and not any(
            b["room_id"]==r["id"] and b["status"] not in ("cancelled","checked_out")
            and b["check_in"]<str(p.check_out) and b["check_out"]>str(p.check_in) for b in self.bookings)]
    async def book(self,p,customer_id=None):
        async with self.lock:
            existing=next((b for b in self.bookings if b["request_id"]==str(p.request_id)),None)
            if existing:
                if existing.get("customer_id")!=customer_id or any(existing[k]!=p.model_dump(mode="json")[k] for k in ("room_id","check_in","check_out","guest_email","guests")): error(409,"Booking request already used")
                return existing
            room=next((r for r in await self.availability(p) if r["id"]==str(p.room_id)),None)
            if not room: error(409,"That room is no longer available for these dates")
            b=dict(p.model_dump(mode="json"),customer_id=customer_id,id=str(uuid4()),reference="IKM-"+secrets.token_hex(12).upper(),status="confirmed",payment_status="unpaid",total_cents=room["rate_cents"]*(p.check_out-p.check_in).days,room_name=room["name"],created_at=datetime.now(timezone.utc).isoformat())
            self.bookings.append(b)
            return b
    async def lookup(self,p):
        return next((b for b in self.bookings if b["reference"]==p.reference.strip().upper() and b["guest_email"]==p.email),None)
    async def all_bookings(self): return self.bookings[::-1]
    async def save_room(self,p,room_id=None):
        async with self.lock:
            if any(r["number"]==p.number and r["id"]!=room_id for r in self.rooms): error(409,"Room number already exists")
            if room_id:
                r=next((r for r in self.rooms if r["id"]==room_id),None)
                if not r: error(404,"Room not found")
                r.update(p.model_dump());return r
            r=dict(p.model_dump(),id=str(uuid4()));self.rooms.append(r);return r
    async def update(self,bid,p):
        async with self.lock:
            b=next((b for b in self.bookings if b["id"]==bid),None)
            if not b: error(404,"Booking not found")
            validate_transition(b,p)
            b.update(p.model_dump(exclude_none=True));return b
    async def login(self,p,request):
        expected=config(request,"DEMO_ADMIN_PASSWORD","demo-lodge-2026")
        if not (hmac.compare_digest(p.email.lower(),"admin@demo.local") and hmac.compare_digest(p.password,expected)): error(401,"Invalid login")
        token=secrets.token_urlsafe(32);self.sessions[token]=datetime.now(timezone.utc)+timedelta(hours=2)
        return {"access_token":token}
    async def verify(self,token):
        if self.sessions.get(token,datetime.min.replace(tzinfo=timezone.utc))<datetime.now(timezone.utc): error(401,"Please sign in again")
    def _customer_session(self,user):
        access=secrets.token_urlsafe(32);refresh=secrets.token_urlsafe(40)
        self.customer_sessions[access]=(user,datetime.now(timezone.utc)+timedelta(hours=1))
        self.customer_refresh[refresh]=(user,access)
        return {"access_token":access,"refresh_token":refresh,"expires_in":3600,"user":user}
    async def customer_signup(self,p):
        email=p.email
        if email=="admin@demo.local":return {"confirmation_required":False}
        if email not in self.customer_accounts:
            salt=secrets.token_bytes(16);digest=hashlib.scrypt(p.password.encode(),salt=salt,n=2**14,r=8,p=1)
            user={"id":str(uuid4()),"email":email,"email_confirmed_at":datetime.now(timezone.utc).isoformat(),"user_metadata":{"name":p.name}}
            self.customer_accounts[email]=(salt,digest,user)
        return {"confirmation_required":False}
    async def customer_login(self,p):
        row=self.customer_accounts.get(p.email.strip().lower())
        if not row:error(401,"Invalid email or password")
        salt,digest,user=row
        if not hmac.compare_digest(digest,hashlib.scrypt(p.password.encode(),salt=salt,n=2**14,r=8,p=1)):error(401,"Invalid email or password")
        return self._customer_session(user)
    async def customer_resume(self,refresh):
        row=self.customer_refresh.pop(refresh,None)
        if not row:error(401,"Please sign in again")
        self.customer_sessions.pop(row[1],None)
        return self._customer_session(row[0])
    async def customer_user(self,token):
        row=self.customer_sessions.get(token)
        if not row or row[1]<datetime.now(timezone.utc):error(401,"Please sign in again")
        return row[0]
    async def customer_logout(self,token,refresh):
        row=self.customer_refresh.pop(refresh,None)
        if row:self.customer_sessions.pop(row[1],None)
        self.customer_sessions.pop(token,None)
    async def customer_recover(self,p):return {"message":"Password reset email is disabled in local demo mode."}
    async def customer_password(self,token,p):
        user=await self.customer_user(token);salt=secrets.token_bytes(16)
        self.customer_accounts[user["email"]]=(salt,hashlib.scrypt(p.password.encode(),salt=salt,n=2**14,r=8,p=1),user)
    async def customer_bookings(self,uid):
        return [b for b in self.bookings[::-1] if b.get("customer_id")==uid]
    async def customer_claim(self,user,reference):
        async with self.lock:
            b=next((b for b in self.bookings if b["reference"]==reference.strip().upper() and b["guest_email"]==user["email"] and b.get("customer_id") in (None,user["id"])),None)
            if b:b["customer_id"]=user["id"]
            return b
    async def customer_cancel(self,uid,bid):
        async with self.lock:
            b=next((b for b in self.bookings if b["id"]==bid and b.get("customer_id")==uid),None)
            if not b:return None
            if b["status"]!="confirmed" or b["payment_status"]!="unpaid" or b["check_in"]<=str(today()):error(409,"Contact the lodge for cancellation")
            b["status"]="cancelled";return b


DEMO=None
def validate_transition(b,p):
    allowed={"confirmed":{"checked_in","cancelled"},"checked_in":{"checked_out"},"checked_out":set(),"cancelled":set()}
    if p.status and p.status!=b["status"] and p.status not in allowed[b["status"]]: error(409,"Invalid booking status transition")
    if p.status=="checked_in" and str(today())<b["check_in"]: error(409,"Guest cannot check in before their arrival date")
    if p.payment_status=="refunded" and b["payment_status"]!="paid": error(409,"Only a paid booking can be marked refunded")

async def http(request,url,method="GET",headers=None,payload=None):
    if request.scope.get("env") is not None:
        from workers import fetch
        opts={"method":method,"headers":headers or {}}
        if payload is not None: opts["body"]=json.dumps(payload)
        res=await fetch(url,**opts)
        return res.status, (None if res.status==204 else await res.json())
    import httpx
    async with httpx.AsyncClient(timeout=12) as client:
        res=await client.request(method,url,headers=headers,json=payload)
        return res.status_code,(None if res.status_code==204 or not res.content else res.json())

class SupabaseStore:
    def __init__(self,request):
        self.request=request
        self.url=config(request,"SUPABASE_URL").rstrip("/")
        self.key=config(request,"SUPABASE_SERVER_KEY")
        self.public=config(request,"SUPABASE_PUBLISHABLE_KEY")
        if not self.url.startswith("https://") or not self.key or not self.public: error(503,"Lodge database is not configured")
    async def call(self,path,method="GET",payload=None,auth=False,token=None):
        key=self.public if auth else self.key
        headers={"apikey":key,"Content-Type":"application/json","Prefer":"return=representation"}
        if token: headers["Authorization"]="Bearer "+token
        elif not key.startswith(("sb_secret_","sb_publishable_")): headers["Authorization"]="Bearer "+key
        try: code,data=await http(self.request,self.url+path,method,headers,payload)
        except Exception: error(503,"Database temporarily unavailable")
        if code>=400:
            if auth: error(401,"Invalid or expired sign-in")
            if code==409 or data.get("code") in ("23P01","23505","P0001"): error(409,"Unable to complete request: availability or record changed")
            if code==404: error(404,"Record not found")
            error(503,"Database request failed")
        return data
    async def all_rooms(self):
        return await self.call("/rest/v1/lodge_rooms?select=*&order=number.asc&limit=500")
    async def availability(self,p):
        return await self.call("/rest/v1/rpc/lodge_available","POST",{"p_in":str(p.check_in),"p_out":str(p.check_out),"p_guests":p.guests})
    async def book(self,p,customer_id=None):
        data=p.model_dump(mode="json")
        if customer_id:data["customer_id"]=customer_id
        return await self.call("/rest/v1/rpc/lodge_book","POST",{"p":data})
    async def lookup(self,p):
        from urllib.parse import quote
        rows=await self.call("/rest/v1/lodge_bookings?select=*&reference=eq."+quote(p.reference.strip().upper(),safe="")+"&guest_email=eq."+quote(p.email,safe="")+"&limit=1")
        return rows[0] if rows else None
    async def all_bookings(self):
        # Paginated retrieval in batches, bounded for MVP; dashboard marks cap.
        rows=[]
        for offset in range(0,5000,500):
            part=await self.call(f"/rest/v1/lodge_bookings?select=*&order=created_at.desc&limit=500&offset={offset}")
            rows+=part
            if len(part)<500:break
        return rows
    async def save_room(self,p,room_id=None):
        if room_id:
            rows=await self.call("/rest/v1/lodge_rooms?id=eq."+room_id,"PATCH",p.model_dump())
        else: rows=await self.call("/rest/v1/lodge_rooms","POST",p.model_dump())
        if not rows:error(404,"Room not found")
        return rows[0]
    async def update(self,bid,p):
        return await self.call("/rest/v1/rpc/lodge_update_booking","POST",{"p_id":bid,"p_status":p.status,"p_payment":p.payment_status})
    async def login(self,p,request):
        data=await self.call("/auth/v1/token?grant_type=password","POST",{"email":p.email,"password":p.password},auth=True)
        await self.verify(data["access_token"])
        return {"access_token":data["access_token"]}
    async def verify(self,token):
        user=await self.call("/auth/v1/user",auth=True,token=token)
        try: uid=str(UUID(user["id"]))
        except (KeyError,ValueError):error(401,"Invalid session")
        admins=await self.call("/rest/v1/lodge_admins?select=user_id&user_id=eq."+uid+"&limit=1")
        if not admins:error(403,"Staff access required")
    async def customer_auth(self,path,method="POST",payload=None,token=None,kind="login"):
        headers={"apikey":self.public,"Content-Type":"application/json"}
        if token:headers["Authorization"]="Bearer "+token
        try:status,data=await http(self.request,self.url+"/auth/v1/"+path,method,headers,payload)
        except Exception:error(503,"Customer sign-in service is temporarily unavailable")
        if status>=400:
            code=data.get("error_code") or data.get("code") if isinstance(data,dict) else ""
            if status==429:error(429,"Too many attempts. Please wait before trying again.")
            if code in ("email_not_confirmed",):error(403,"Please verify your email address before signing in.")
            if kind in ("signup","recover") and (status>=500 or code in ("email_address_not_authorized","over_email_send_rate_limit","smtp_error")):error(503,"Verification email could not be sent. Please try again later or contact the lodge.")
            if kind=="signup" and code in ("user_already_exists","email_exists"):return {}
            if kind=="signup" and code in ("weak_password","validation_failed"):error(422,"Choose a stronger password and valid email address.")
            if kind=="recover" and status in (400,404,422):return {}
            if kind=="password":error(422,"Password could not be updated. Use a different strong password or request a new reset link.")
            error(401,"Invalid email, password or expired session")
        return data
    def redirect(self,kind):
        from urllib.parse import quote
        origin=config(self.request,"LODGE_SITE_URL","https://ikm-lodge-staging.onrender.com").rstrip("/")
        if not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]+)?",origin):error(503,"Account email redirect is not configured")
        return quote(origin+"/?auth="+kind,safe="")
    async def google_start(self,verifier):
        from urllib.parse import urlencode,unquote
        settings=await self.customer_auth("settings","GET")
        if settings.get("external",{}).get("google") is not True:
            error(503,"Google sign-in is not configured yet. Sign in with your email for now.")
        challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        return self.url+"/auth/v1/authorize?"+urlencode({"provider":"google","redirect_to":unquote(self.redirect("google")),"code_challenge":challenge,"code_challenge_method":"s256"})
    async def google_exchange(self,code,verifier):
        return await self.customer_auth("token?grant_type=pkce",payload={"auth_code":code,"code_verifier":verifier})
    async def customer_signup(self,p):
        await self.customer_auth("signup?redirect_to="+self.redirect("confirmed"),payload={"email":p.email,"password":p.password,"data":{"name":p.name}},kind="signup")
        # Do not grant a session during signup; require a normal verified sign-in.
        return {"confirmation_required":True}
    async def customer_login(self,p):
        return await self.customer_auth("token?grant_type=password",payload={"email":p.email.strip().lower(),"password":p.password})
    async def customer_resume(self,refresh):
        return await self.customer_auth("token?grant_type=refresh_token",payload={"refresh_token":refresh})
    async def customer_user(self,token):
        return await self.customer_auth("user","GET",token=token)
    async def customer_logout(self,token,refresh):
        if token:
            # Supabase logout returns 204 without JSON; direct request avoids parsing an empty response.
            headers={"apikey":self.public,"Authorization":"Bearer "+token}
            try:await http(self.request,self.url+"/auth/v1/logout?scope=local","POST",headers)
            except Exception:pass
    async def customer_recover(self,p):
        await self.customer_auth("recover?redirect_to="+self.redirect("recovery"),payload={"email":p.email},kind="recover")
        return {"message":"If the account exists, a password reset link will be sent."}
    async def customer_password(self,token,p):
        await self.customer_auth("user","PUT",payload={"password":p.password},token=token,kind="password")
    async def customer_bookings(self,uid):
        return await self.call("/rest/v1/lodge_bookings?select=*&customer_id=eq."+uid+"&order=created_at.desc&limit=250")
    async def customer_claim(self,user,reference):
        return await self.call("/rest/v1/rpc/lodge_claim_booking","POST",{"p_customer":user["id"],"p_email":user["email"],"p_reference":reference})
    async def customer_cancel(self,uid,bid):
        return await self.call("/rest/v1/rpc/lodge_customer_cancel","POST",{"p_customer":uid,"p_id":bid})


def store(request):
    global DEMO
    if demo(request):
        if DEMO is None: DEMO=DemoStore()
        return DEMO
    return SupabaseStore(request)

async def staff(request,authorization):
    if not authorization or not authorization.startswith("Bearer "):error(401,"Staff sign-in required")
    db=store(request)
    await db.verify(authorization[7:])
    return db
def public_booking(b):
    return {k:b[k] for k in ("reference","room_name","check_in","check_out","guests","status","payment_status","total_cents")}
def public_room(r):
    return {**{k:r[k] for k in ("id","name","kind","description","capacity","beds","ensuite","rate_cents","amenities","image_url")},
        "photo_urls":r.get("photo_urls",[]),"tour_model_id":r.get("tour_model_id","")}
def validate_room_photos(request,p):
    if not demo(request) and any(x.startswith("/") for x in [p.image_url,*p.photo_urls]):
        error(422,"Upload a photo to the live storage service")

@app.middleware("http")
async def protection(request,call_next):
    if request.method in ("POST","PATCH","PUT"):
        length=request.headers.get("content-length")
        is_photo=request.url.path=="/api/admin/room-photo" and request.method=="POST"
        limit=3*1024*1024 if is_photo else 16000
        if length and (not length.isdecimal() or int(length)>limit): return JSONResponse({"detail":"Request too large"},413)
        if not is_photo and len(await request.body())>limit:return JSONResponse({"detail":"Request too large"},413)
    # Optional shared key restricts direct API access to the configured Cloudflare gateway.
    origin_key=config(request,"ORIGIN_SHARED_SECRET")
    if request.url.path.startswith("/api/") and request.url.path!="/api/info" and origin_key:
        if not hmac.compare_digest(request.headers.get("x-ikm-origin-key",""),origin_key):
            return JSONResponse({"detail":"Gateway authorization required"},403)
    # Worker binding is optional in local mode; require production limiters.
    env=request.scope.get("env")
    if env is not None and request.method=="POST" and request.url.path in ("/api/bookings","/api/lookup","/api/admin/login","/api/assistant","/api/customer/signup","/api/customer/login","/api/customer/session","/api/customer/recover","/api/customer/claim","/api/customer/bookings","/api/customer/logout","/api/customer/password","/api/customer/google/start","/api/customer/google/exchange","/api/mobile/login","/api/mobile/fiscal/test-status"):
        try:
            from js import JSON
            ip=request.headers.get("cf-connecting-ip","unknown")
            limiter=env.RATE_LIMITER
            result=await limiter.limit(JSON.parse(json.dumps({"key":ip+":"+request.url.path})))
            if not result.success: return JSONResponse({"detail":"Too many requests. Try again shortly."},429)
        except Exception:
            return JSONResponse({"detail":"Security service unavailable"},503)
    if request.url.path.startswith("/api/customer/") and request.method in ("POST","PATCH","PUT","DELETE"):
        # Cookie-bearing customer actions must be initiated by the same-origin application; HTML forms cannot set this header.
        if request.headers.get("x-ikm-customer")!="1":return JSONResponse({"detail":"Customer request header required"},403)
    response=await call_next(request)
    response.headers["Cache-Control"]="no-store"
    response.headers["X-Content-Type-Options"]="nosniff"
    response.headers["Referrer-Policy"]="same-origin"
    if config(request,"STAGING_MODE","false")=="true":response.headers["X-Robots-Tag"]="noindex"
    return response

@app.get("/api/info")
async def info(request:Request):
    return {"name":config(request,"LODGE_NAME","IKM Lodge"),"demo":demo(request),"staging":config(request,"STAGING_MODE","false")=="true","currency":"USD","check_in":"2:00 PM","check_out":"10:00 AM","payment":"Pay at the lodge","assistant":"AI-assisted when configured; otherwise guided help"}

@app.get("/api/rooms")
async def rooms(request:Request):
    return [public_room(r) for r in await store(request).all_rooms() if r["active"]]

@app.post("/api/availability")
async def availability(p:Stay,request:Request):
    return [public_room(r) for r in await store(request).availability(p)]

@app.post("/api/bookings",status_code=201)
async def book(p:Booking,request:Request):
    return public_booking(await store(request).book(p))

@app.post("/api/lookup")
async def lookup(p:Lookup,request:Request):
    result=await store(request).lookup(p)
    if not result:error(404,"No reservation matches those details")
    return public_booking(result)

CUSTOMER_COOKIE="ikm_customer_refresh"
GOOGLE_COOKIE="ikm_google_verifier"
GOOGLE_PATH="/api/customer/google/exchange"
def customer_identity(raw):
    try:uid=str(UUID(raw["id"]));email=email_valid(raw["email"])
    except (KeyError,TypeError,ValueError):error(401,"Invalid customer session")
    if not raw.get("email_confirmed_at") or raw.get("is_anonymous"):error(403,"Verify your email address first")
    meta=raw.get("user_metadata") or {}
    return {"id":uid,"email":email,"name":str(meta.get("name") or meta.get("full_name") or email.split("@")[0])[:100]}
def customer_token(authorization):
    if not authorization or not authorization.startswith("Bearer ") or len(authorization)>12000:error(401,"Customer sign-in required")
    return authorization[7:]
async def customer_guard(request,authorization):
    db=store(request);user=customer_identity(await db.customer_user(customer_token(authorization)))
    return db,user
def customer_receipt(b):
    return {**public_booking(b),"id":b["id"],"special_requests":b.get("special_requests",""),"guest_name":b["guest_name"],"guest_phone":b["guest_phone"],"can_cancel":b["status"]=="confirmed" and b["payment_status"]=="unpaid" and b["check_in"]>str(today())}
def customer_session_result(request,data):
    user=customer_identity(data.get("user") or {})
    if not data.get("access_token") or not data.get("refresh_token"):error(401,"Please sign in again")
    res=JSONResponse({"access_token":data["access_token"],"expires_in":data.get("expires_in",3600),"user":user})
    res.set_cookie(CUSTOMER_COOKIE,data["refresh_token"],httponly=True,secure=not demo(request),samesite="strict",path="/api/customer",max_age=30*24*3600)
    return res
@app.post("/api/customer/google/start")
async def google_start(request:Request):
    if demo(request):error(503,"Google sign-in is unavailable in the local demo.")
    verifier=secrets.token_urlsafe(48)
    url=await store(request).google_start(verifier)
    res=JSONResponse({"url":url})
    res.set_cookie(GOOGLE_COOKIE,verifier,httponly=True,secure=True,samesite="lax",path=GOOGLE_PATH,max_age=300)
    return res
@app.post(GOOGLE_PATH)
async def google_exchange(p:GoogleExchange,request:Request):
    if demo(request):error(503,"Google sign-in is unavailable in the local demo.")
    verifier=request.cookies.get(GOOGLE_COOKIE,"")
    if not re.fullmatch(r"[A-Za-z0-9_-]{64}",verifier):error(401,"Google sign-in expired. Start again.")
    result=customer_session_result(request,await store(request).google_exchange(p.code,verifier))
    result.delete_cookie(GOOGLE_COOKIE,path=GOOGLE_PATH,secure=True,httponly=True,samesite="lax")
    return result

@app.post("/api/customer/signup",status_code=201)
async def customer_signup(p:CustomerSignup,request:Request):
    return await store(request).customer_signup(p)
@app.post("/api/customer/login")
async def customer_login(p:Login,request:Request):
    return customer_session_result(request,await store(request).customer_login(p))
@app.post("/api/customer/session")
async def customer_session(request:Request):
    refresh=request.cookies.get(CUSTOMER_COOKIE)
    if not refresh:error(401,"Please sign in again")
    return customer_session_result(request,await store(request).customer_resume(refresh))
@app.post("/api/customer/logout")
async def customer_logout(request:Request,authorization:str|None=Header(default=None)):
    token=authorization[7:] if authorization and authorization.startswith("Bearer ") else ""
    refresh=request.cookies.get(CUSTOMER_COOKIE,"")
    await store(request).customer_logout(token,refresh)
    res=JSONResponse({"ok":True});res.delete_cookie(CUSTOMER_COOKIE,path="/api/customer",secure=not demo(request),httponly=True,samesite="strict");return res
@app.post("/api/customer/recover")
async def customer_recover(p:CustomerEmail,request:Request):
    return await store(request).customer_recover(p)
@app.post("/api/customer/password")
async def customer_password(p:CustomerPassword,request:Request,authorization:str|None=Header(default=None)):
    db,user=await customer_guard(request,authorization)
    await db.customer_password(customer_token(authorization),p)
    return {"ok":True}
@app.get("/api/customer/me")
async def customer_me(request:Request,authorization:str|None=Header(default=None)):
    db,user=await customer_guard(request,authorization)
    return {"user":user,"bookings":[customer_receipt(b) for b in await db.customer_bookings(user["id"])]}
@app.post("/api/customer/bookings",status_code=201)
async def customer_book(p:Booking,request:Request,authorization:str|None=Header(default=None)):
    db,user=await customer_guard(request,authorization)
    # Never trust ownership or email from the browser.
    if p.guest_email!=user["email"]:error(422,"Use your verified account email to book")
    return customer_receipt(await db.book(p,user["id"]))
@app.post("/api/customer/claim")
async def customer_claim(p:ClaimBooking,request:Request,authorization:str|None=Header(default=None)):
    db,user=await customer_guard(request,authorization)
    b=await db.customer_claim(user,p.reference)
    if not b:error(404,"No matching reservation is available to link to this account")
    return customer_receipt(b)
@app.post("/api/customer/bookings/{bid}/cancel")
async def customer_cancel(bid:UUID,request:Request,authorization:str|None=Header(default=None)):
    db,user=await customer_guard(request,authorization)
    b=await db.customer_cancel(user["id"],str(bid))
    if not b:error(404,"Reservation not found")
    return customer_receipt(b)

@app.post("/api/admin/login")
async def login(p:Login,request:Request):return await store(request).login(p,request)

@app.get("/api/admin/data")
async def admin_data(request:Request,authorization:str|None=Header(default=None)):
    db=await staff(request,authorization)
    return {"rooms":await db.all_rooms(),"bookings":await db.all_bookings()}

@app.post("/api/admin/rooms",status_code=201)
async def create_room(p:Room,request:Request,authorization:str|None=Header(default=None)):
    db=await staff(request,authorization)
    validate_room_photos(request,p)
    return await db.save_room(p)

@app.put("/api/admin/rooms/{room_id}")
async def edit_room(room_id:UUID,p:Room,request:Request,authorization:str|None=Header(default=None)):
    db=await staff(request,authorization)
    validate_room_photos(request,p)
    return await db.save_room(p,str(room_id))

@app.post("/api/admin/room-photo",status_code=201)
async def upload_room_photo(request:Request,authorization:str|None=Header(default=None)):
    db=await staff(request,authorization)
    if request.headers.get("content-type","").split(";")[0] not in ("image/jpeg","image/png","image/webp"):
        error(415,"Choose a JPEG, PNG or WebP photo")
    data=bytearray()
    async for part in request.stream():
        if len(data)+len(part)>3*1024*1024:error(413,"Photo is too large; maximum 3 MB after compression")
        data.extend(part)
    if not data:error(422,"No photo was provided")
    try:
        import io
        from PIL import Image,ImageOps
        with Image.open(io.BytesIO(data)) as im:
            if im.format not in ("JPEG","PNG","WEBP") or im.width*im.height>20_000_000 or getattr(im,"n_frames",1)>1:
                error(415,"Choose a single-frame JPEG, PNG or WebP photo under 20 megapixels")
            im=ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((1600,1600))
            out=io.BytesIO()
            im.save(out,format="JPEG",quality=83,optimize=True,progressive=True)
            data=out.getvalue()
            if len(data)>1024*1024:error(413,"Please choose a smaller photo")
    except HTTPException:raise
    except ImportError:error(503,"Photo processing is available on the Python origin")
    except Exception:error(415,"The file is not a valid supported image")
    name=uuid4().hex+".jpg"
    if demo(request):
        if len(db.photos)>=24:error(429,"Demo photo limit reached; restart the local demo")
        db.photos[name]=data
        return {"url":"/api/demo/photo/"+name}
    key=db.key
    if not key.startswith("sb_secret_") and not key.startswith("eyJ"):
        error(503,"Lodge storage is not configured")
    headers={"apikey":key,"Content-Type":"image/jpeg","Cache-Control":"max-age=3600","x-upsert":"false"}
    if not key.startswith("sb_secret_"):headers["Authorization"]="Bearer "+key
    try:
        import httpx
        async with httpx.AsyncClient(timeout=20) as client:
            result=await client.post(db.url+"/storage/v1/object/lodge-room-photos/"+name,headers=headers,content=data)
            if result.status_code>=400:error(503,"Photo storage is unavailable; please retry")
    except HTTPException:raise
    except Exception:error(503,"Photo storage is unavailable; please retry")
    return {"url":db.url+"/storage/v1/object/public/lodge-room-photos/"+name}

@app.get("/api/demo/photo/{name}")
async def demo_photo(name:str,request:Request):
    if not demo(request):error(404,"Not found")
    db=store(request)
    if name not in db.photos:error(404,"Not found")
    return Response(content=db.photos[name],media_type="image/jpeg")

@app.patch("/api/admin/bookings/{bid}")
async def update_booking(bid:UUID,p:UpdateBooking,request:Request,authorization:str|None=Header(default=None)):
    return await (await staff(request,authorization)).update(str(bid),p)

@app.post("/api/assistant")
async def assistant(p:Chat,request:Request):
    room_list=[public_room(r) for r in await store(request).all_rooms() if r["active"]]
    context=[{"name":r["name"],"kind":r["kind"],"ensuite":r["ensuite"],"capacity":r["capacity"],"nightly_usd":r["rate_cents"]/100,"amenities":r["amenities"],"beds":r["beds"]} for r in room_list]
    env=request.scope.get("env")
    if env is not None and config(request,"ENABLE_AI","false")=="true":
        try:
            from js import JSON
            messages=[{"role":"system","content":"You are a concise lodge booking assistant. Only answer questions about rooms, the booking process and policies. Use supplied room facts, never invent availability; direct users to the availability form. No access to bookings or payment, never request private data. Check-in 2 PM, check-out 10 AM; payment at lodge. Room facts: "+json.dumps(context[:30])},{"role":"user","content":re.sub(r"[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+?\d[\d\s().-]{6,}\d)","[redacted]",p.message)}]
            result=await env.AI.run(config(request,"AI_MODEL","@cf/ibm-granite/granite-4.0-h-micro"),JSON.parse(json.dumps({"messages":messages,"max_tokens":200,"temperature":0.2})))
            if result.response:return {"answer":str(result.response),"mode":"ai"}
        except Exception: pass
    q=p.message.lower()
    if any(x in q for x in ("check in","check-in","check out","check-out","arrival")): answer="Check-in is from 2:00 PM and check-out is by 10:00 AM. Contact the lodge directly for special arrangements."
    elif any(x in q for x in ("payment","pay","refund","cancel")): answer="Reservations are paid at the lodge. For cancellations or refunds, contact the lodge directly with your booking reference."
    elif any(x in q for x in ("book","availability","available","date","reserve")):answer="Choose your check-in and check-out dates and guest count, then select Find my room. Available rooms are checked live. You can reserve a room and receive a booking reference without paying online."
    elif any(x in q for x in ("ensuite","bath","room","price","cost","family","rate","wifi","wi-fi","breakfast")):
        relevant=[r for r in context if not ("family" in q and r["capacity"]<3) and not ("ensuite" in q and not r["ensuite"])]
        answer="Here are our listed room options (availability varies by date):\n"+("\n".join(f'• {r["name"]} — ${r["nightly_usd"]:.2f}/night, sleeps {r["capacity"]}, {"en-suite" if r["ensuite"] else "shared bathroom"}; '+", ".join(r["amenities"]) for r in relevant[:8]) or "No matching rooms listed.")
    else:answer="I can help you compare rooms, check booking steps, understand payment and check-in times. What would you like to know?"
    return {"answer":answer,"mode":"guided"}

# Cloudflare's documented ASGI adapter. Local Uvicorn imports the same app.
try:
    from workers import asgi
    Default=asgi.entrypoint(app)
except ImportError: pass

# Mobile operations are separate from guest and legacy staff portals.
from .mobile_api import router as mobile_router
app.include_router(mobile_router)
