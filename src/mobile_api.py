"""Permissioned lodge mobile operations. No production fiscal submissions."""
import ssl, re
from typing import Literal
from uuid import UUID
from datetime import date, datetime, timezone, timedelta
from fastapi import APIRouter, Request, Header, HTTPException
from pydantic import BaseModel, Field, ConfigDict, ValidationError, field_validator
from . import main as core

router=APIRouter(prefix="/api/mobile")
class Data(BaseModel):
    model_config=ConfigDict(extra="forbid")
class RoomAdd(Data):
    number:str=Field(min_length=1,max_length=18)
    name:str=Field(min_length=2,max_length=80)
    kind:Literal["Standard","Deluxe","Suite","Family"]
    description:str=Field(min_length=3,max_length=900)
    beds:str=Field(min_length=1,max_length=80)
    capacity:int=Field(ge=1,le=12,strict=True)
    rate_cents:int=Field(ge=100,le=1000000,strict=True)
    active:bool=Field(strict=True)
class BookingCreate(Data):
    room_id:UUID
    check_in:date
    check_out:date
    guests:int=Field(ge=1,le=12,strict=True)
    guest_name:str=Field(min_length=2,max_length=100)
    guest_email:str=Field(min_length=5,max_length=254)
    guest_phone:str=Field(min_length=7,max_length=40)
    @field_validator("guest_email")
    @classmethod
    def email(cls,v):return core.email_valid(v)
class BookingStatus(Data):
    booking_request_id:UUID
    status:Literal["checked_in","checked_out","cancelled"]
class StockAdd(Data):
    sku:str=Field(min_length=1,max_length=40)
    name:str=Field(min_length=1,max_length=100)
    min_qty:int=Field(ge=0,le=1000000,strict=True)
    price_cents:int=Field(ge=1,le=10000000,strict=True)
class StockMovement(Data):
    stock_id:UUID
    qty:int=Field(ge=1,le=1000000,strict=True)
class InvoiceLine(Data):
    stock_id:UUID
    qty:int=Field(ge=1,le=10000,strict=True)
    unit_cents:int=Field(ge=1,le=10000000,strict=True)
class InvoiceIssue(Data):
    booking_request_id:UUID|None=None
    customer:str=Field(default="",max_length=100)
    items:list[InvoiceLine]=Field(max_length=30)
    expected_total_cents:int=Field(ge=1,le=1000000000,strict=True)
class ReceiptRecord(Data):
    invoice_id:UUID
    amount_cents:int=Field(ge=1,le=1000000000,strict=True)
    method:Literal["cash","card","mobile","bank"]
    payment_ref:str=Field(default="",max_length=100)
class FiscalPrepare(Data):
    invoice_id:UUID
class Operation(Data):
    id:UUID
    kind:Literal["room_add","booking_create","booking_status","stock_add","stock_receive","stock_consume","invoice_issue","receipt_record","fiscal_prepare"]
    data:dict
    captured_at:datetime
SCHEMAS={"room_add":RoomAdd,"booking_create":BookingCreate,"booking_status":BookingStatus,
         "stock_add":StockAdd,"stock_receive":StockMovement,"stock_consume":StockMovement,
         "invoice_issue":InvoiceIssue,"receipt_record":ReceiptRecord,"fiscal_prepare":FiscalPrepare}
OWNER_ONLY={"room_add","stock_add","stock_receive","fiscal_prepare"}
def enabled(request):
    return not core.demo(request) and core.config(request,"MOBILE_OPERATIONS_ENABLED","false")=="true"
def require_enabled(request):
    if not enabled(request):raise HTTPException(503,"Mobile cloud operations are not enabled. Use the offline demo only.")
def database(request):
    require_enabled(request)
    return core.SupabaseStore(request)
async def identity(db,token):
    if not token:raise HTTPException(401,"Sign in required")
    user=await db.customer_user(token)
    try:uid=str(UUID(user["id"]))
    except (TypeError,ValueError,KeyError):raise HTTPException(401,"Invalid sign-in")
    if not user.get("email_confirmed_at"):raise HTTPException(403,"Verified staff email required")
    actor=await db.call("/rest/v1/rpc/lodge_mobile_actor","POST",{"p_actor":uid})
    if not isinstance(actor,dict) or actor.get("id")!=uid or actor.get("role") not in ("owner","cashier"):
        raise HTTPException(403,"Mobile staff access required")
    return actor
async def authorize(request,authorization,owner=False):
    db=database(request)
    if not authorization or not authorization.startswith("Bearer "):raise HTTPException(401,"Sign in required")
    actor=await identity(db,authorization[7:])
    if owner and actor["role"]!="owner":raise HTTPException(403,"Owner permission required")
    return db,actor
@router.get("/health")
async def mobile_health(request:Request):
    return {"protocol":"lodge-mobile-v1","enabled":enabled(request),"fiscal_live":False}
@router.post("/login")
async def mobile_login(p:core.Login,request:Request):
    db=database(request)
    result=await db.customer_login(p)
    token=result.get("access_token")
    actor=await identity(db,token)
    return {"access_token":token,"actor":actor}
@router.get("/snapshot")
async def snapshot(request:Request,authorization:str|None=Header(default=None)):
    db,actor=await authorize(request,authorization)
    result=await db.call("/rest/v1/rpc/lodge_mobile_snapshot","POST",{"p_actor":actor["id"]})
    return result
@router.post("/operations")
async def operation(p:Operation,request:Request,authorization:str|None=Header(default=None)):
    db,actor=await authorize(request,authorization,owner=p.kind in OWNER_ONLY)
    try:data=SCHEMAS[p.kind].model_validate(p.data).model_dump(mode="json")
    except ValidationError:raise HTTPException(422,"Invalid operation details")
    if p.kind=="booking_create":
        a=date.fromisoformat(data["check_in"]);b=date.fromisoformat(data["check_out"])
        if not 1<=(b-a).days<=60:raise HTTPException(422,"Select a stay of 1–60 nights")
    if p.captured_at.tzinfo is None or p.captured_at>datetime.now(timezone.utc)+timedelta(minutes=5):raise HTTPException(422,"Check the device clock")
    data["captured_at"]=p.captured_at.astimezone(timezone.utc).isoformat()
    return await db.call("/rest/v1/rpc/lodge_mobile_apply","POST",{"p_actor":actor["id"],"p_id":str(p.id),"p_kind":p.kind,"p_data":data})
@router.get("/fiscal/status")
async def fiscal_status(request:Request,authorization:str|None=Header(default=None)):
    await authorize(request,authorization,owner=True)
    return {"mode":"sandbox_only","configured":core.config(request,"FDMS_TEST_STATUS_ENABLED")=="true","live":False,"submission_enabled":False}
@router.post("/fiscal/test-status")
async def fiscal_test_status(request:Request,authorization:str|None=Header(default=None)):
    await authorize(request,authorization,owner=True)
    if core.config(request,"FDMS_TEST_STATUS_ENABLED")!="true":
        raise HTTPException(503,"ZIMRA test device is not configured")
    if request.scope.get("env") is not None:raise HTTPException(503,"Test mTLS requires the Python origin")
    device=core.config(request,"FDMS_TEST_DEVICE_ID")
    model=core.config(request,"FDMS_TEST_MODEL")
    version=core.config(request,"FDMS_TEST_MODEL_VERSION")
    cert=core.config(request,"FDMS_TEST_CERT_FILE")
    key=core.config(request,"FDMS_TEST_KEY_FILE")
    if not (re.fullmatch(r"[1-9][0-9]{0,9}",device) and model and version and cert and key):
        raise HTTPException(503,"Test device identity or certificate missing")
    try:
        import httpx
        context=ssl.create_default_context()
        context.load_cert_chain(cert,key)
        # Never route to live FDMS, disable redirects, do not print or return certificates.
        async with httpx.AsyncClient(verify=context,timeout=30,follow_redirects=False,trust_env=False) as client:
            response=await client.get("https://fdmsapitest.zimra.co.zw/Device/v1/"+device+"/GetStatus",headers={"DeviceModelName":model,"DeviceModelVersionNo":version})
        if response.status_code!=200:raise ValueError("Provider rejected test status")
        result=response.json()
        if not result.get("operationID") or not result.get("fiscalDayStatus"):raise ValueError("Unrecognized response")
    except Exception:
        raise HTTPException(503,"Test status could not be verified with ZIMRA")
    return {"mode":"sandbox_only","operation_id":result["operationID"],"fiscal_day_status":result["fiscalDayStatus"],"live":False,"submission_enabled":False}
