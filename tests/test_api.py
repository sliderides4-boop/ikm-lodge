import unittest, os, asyncio
from datetime import timedelta
from uuid import uuid4
from fastapi.testclient import TestClient
from src import main
import httpx

class LodgeTests(unittest.TestCase):
    def setUp(self):
        os.environ["LODGE_MODE"]="demo"
        main.DEMO=None
        self.client=TestClient(main.app)
        self.room=self.client.get("/api/rooms").json()[0]
        self.stay={"check_in":str(main.today()),"check_out":str(main.today()+timedelta(days=2)),"guests":2}
        self.booking={**self.stay,"room_id":self.room["id"],"request_id":str(uuid4()),"guest_email":"guest@example.com","guest_name":"Test Guest","guest_phone":"+263770000000"}
    def login(self):
        r=self.client.post("/api/admin/login",json={"email":"admin@demo.local","password":"demo-lodge-2026"})
        self.assertEqual(r.status_code,200)
        return {"Authorization":"Bearer "+r.json()["access_token"]}
    def test_booking_price_availability_and_lookup(self):
        r=self.client.post("/api/bookings",json={**self.booking,"total_cents":1})
        self.assertEqual(r.status_code,201,r.text)
        a=r.json();self.assertEqual(a["total_cents"],self.room["rate_cents"]*2)
        self.assertNotIn("guest_email",a)
        self.assertEqual(self.client.post("/api/bookings",json=self.booking).json()["reference"],a["reference"])
        available=self.client.post("/api/availability",json=self.stay).json()
        self.assertNotIn(self.room["id"],[x["id"] for x in available])
        self.assertEqual(self.client.post("/api/bookings",json={**self.booking,"request_id":str(uuid4())}).status_code,409)
        self.assertEqual(self.client.post("/api/lookup",json={"reference":a["reference"],"email":"wrong@example.com"}).status_code,404)
        self.assertEqual(self.client.post("/api/lookup",json={"reference":a["reference"],"email":"guest@example.com"}).json(),a)
    def test_validation(self):
        self.assertEqual(self.client.post("/api/availability",json={**self.stay,"check_out":self.stay["check_in"]}).status_code,422)
        self.assertEqual(self.client.post("/api/bookings",json={**self.booking,"guest_email":"not-an-email"}).status_code,422)
        self.assertEqual(self.client.post("/api/bookings",json={**self.booking,"guests":8}).status_code,409)
    def test_admin_access_room_and_cancellation(self):
        self.assertEqual(self.client.get("/api/admin/data").status_code,401)
        self.assertEqual(self.client.get("/api/admin/data",headers={"Authorization":"Bearer fake"}).status_code,401)
        h=self.login()
        r={**main.DEMO_ROOMS[0],"number":"90","name":"Test Suite","ensuite":True,"rate_cents":8000}
        created=self.client.post("/api/admin/rooms",json=r,headers=h)
        self.assertEqual(created.status_code,201,created.text)
        rid=created.json()["id"]
        self.assertTrue(any(x["id"]==rid for x in self.client.get("/api/rooms").json()))
        self.assertEqual(self.client.post("/api/admin/rooms",json=r,headers=h).status_code,409)
        self.assertEqual(self.client.put("/api/admin/rooms/"+rid,json={**r,"active":False},headers=h).status_code,200)
        self.assertFalse(any(x["id"]==rid for x in self.client.get("/api/rooms").json()))
        self.client.post("/api/bookings",json=self.booking)
        b=self.client.get("/api/admin/data",headers=h).json()["bookings"][0]
        self.assertEqual(self.client.patch("/api/admin/bookings/"+b["id"],json={"status":"checked_out"},headers=h).status_code,409)
        self.assertEqual(self.client.patch("/api/admin/bookings/"+b["id"],json={"status":"cancelled"},headers=h).status_code,200)
        self.assertTrue(any(x["id"]==self.room["id"] for x in self.client.post("/api/availability",json=self.stay).json()))
    def test_checkin_checkout_and_payment(self):
        self.client.post("/api/bookings",json=self.booking)
        h=self.login();b=self.client.get("/api/admin/data",headers=h).json()["bookings"][0]
        url="/api/admin/bookings/"+b["id"]
        self.assertEqual(self.client.patch(url,json={"payment_status":"refunded"},headers=h).status_code,409)
        self.assertEqual(self.client.patch(url,json={"payment_status":"paid","status":"checked_in"},headers=h).status_code,200)
        self.assertEqual(self.client.patch(url,json={"status":"checked_out"},headers=h).json()["status"],"checked_out")
    def test_concurrent_reservation(self):
        async def run():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app),base_url="http://test") as c:
                results=await asyncio.gather(*[c.post("/api/bookings",json={**self.booking,"request_id":str(uuid4())}) for _ in range(5)])
                self.assertEqual([r.status_code for r in results].count(201),1)
                self.assertEqual([r.status_code for r in results].count(409),4)
        asyncio.run(run())
    def test_device_photo_upload_and_gallery(self):
        import io
        from PIL import Image
        raw=io.BytesIO(); Image.new("RGB",(200,150),(80,110,90)).save(raw,format="PNG")
        self.assertEqual(self.client.post("/api/admin/room-photo",content=raw.getvalue(),headers={"Content-Type":"image/png"}).status_code,401)
        h={**self.login(),"Content-Type":"image/png"}
        self.assertEqual(self.client.post("/api/admin/room-photo",content=b"not a real image",headers=h).status_code,415)
        result=self.client.post("/api/admin/room-photo",content=raw.getvalue(),headers=h)
        self.assertEqual(result.status_code,201,result.text)
        url=result.json()["url"]; response=self.client.get(url)
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.headers["content-type"],"image/jpeg")
        self.assertEqual(self.client.post("/api/admin/room-photo",content=b"x"*(3*1024*1024+1),headers=h).status_code,413)
        room={**main.DEMO_ROOMS[0],"number":"91","name":"Uploaded Room","image_url":url,"photo_urls":[url],"tour_model_id":"714b70694e2943c68cfc3ed31234dbce"}
        result=self.client.post("/api/admin/rooms",json=room,headers=self.login())
        self.assertEqual(result.status_code,201,result.text)
        published=next(x for x in self.client.get("/api/rooms").json() if x["name"]=="Uploaded Room")
        self.assertEqual(published["photo_urls"],[url])
        self.assertEqual(published["tour_model_id"],room["tour_model_id"])
        result=self.client.post("/api/admin/rooms",json={**room,"number":"92","tour_model_id":"https://evil.invalid/"},headers=self.login())
        self.assertEqual(result.status_code,422)
    def customer(self,email,name):
        client=TestClient(main.app)
        h={"X-IKM-Customer":"1"}
        payload={"email":email,"password":"Customer-demo-2026","name":name}
        self.assertEqual(client.post("/api/customer/signup",json=payload,headers=h).status_code,201)
        r=client.post("/api/customer/login",json=payload,headers=h)
        self.assertEqual(r.status_code,200,r.text)
        self.assertNotIn("refresh_token",r.json());self.assertIn("HttpOnly",r.headers["set-cookie"])
        return client,{**h,"Authorization":"Bearer "+r.json()["access_token"]}
    def test_customer_accounts_ownership_and_session(self):
        a,ha=self.customer("alice@example.test","Alice")
        b,hb=self.customer("bob@example.test","Bob")
        self.assertEqual(a.get("/api/customer/me").status_code,401)
        self.assertEqual(a.get("/api/admin/data",headers=ha).status_code,401)
        self.assertEqual(a.post("/api/customer/session").status_code,403)
        stay={**self.booking,"guest_email":"alice@example.test","check_in":str(main.today()+timedelta(days=1)),"check_out":str(main.today()+timedelta(days=3))}
        self.assertEqual(a.post("/api/customer/bookings",json={**stay,"guest_email":"bob@example.test"},headers=ha).status_code,422)
        r=a.post("/api/customer/bookings",json={**stay,"customer_id":str(uuid4())},headers=ha)
        self.assertEqual(r.status_code,201,r.text);booking=r.json()
        self.assertEqual(a.get("/api/customer/me",headers=ha).json()["bookings"][0]["id"],booking["id"])
        self.assertEqual(b.get("/api/customer/me",headers=hb).json()["bookings"],[])
        self.assertEqual(b.post("/api/customer/bookings/"+booking["id"]+"/cancel",headers=hb).status_code,404)
        self.assertEqual(b.post("/api/customer/claim",json={"reference":booking["reference"]},headers=hb).status_code,404)
        self.assertEqual(self.client.post("/api/bookings",json=stay).status_code,409)
        refresh=a.post("/api/customer/session",headers={"X-IKM-Customer":"1"})
        self.assertEqual(refresh.status_code,200)
        self.assertEqual(a.get("/api/customer/me",headers=ha).status_code,401)
        ha={"X-IKM-Customer":"1","Authorization":"Bearer "+refresh.json()["access_token"]}
        r=a.post("/api/customer/bookings/"+booking["id"]+"/cancel",headers=ha)
        self.assertEqual(r.json()["status"],"cancelled")
        self.assertEqual(a.post("/api/customer/logout",headers=ha).status_code,200)
        self.assertEqual(a.post("/api/customer/session",headers={"X-IKM-Customer":"1"}).status_code,401)
    def test_claim_existing_guest_booking(self):
        result=self.client.post("/api/bookings",json=self.booking).json()
        c,h=self.customer("guest@example.com","Guest")
        self.assertEqual(c.get("/api/customer/me",headers=h).json()["bookings"],[])
        self.assertEqual(c.post("/api/customer/claim",headers=h,json={"reference":result["reference"]}).status_code,200)
        self.assertEqual(c.get("/api/customer/me",headers=h).json()["bookings"][0]["reference"],result["reference"])
        self.assertEqual(c.post("/api/customer/bookings/"+c.get("/api/customer/me",headers=h).json()["bookings"][0]["id"]+"/cancel",headers=h).status_code,409)
    def test_google_pkce_and_verified_customer_session(self):
        from unittest.mock import patch, AsyncMock
        from urllib.parse import parse_qs,urlparse
        import base64, hashlib
        settings=(200,{"external":{"google":True}})
        user={"id":str(uuid4()),"email":"google-user@example.test","email_confirmed_at":"2026-01-01T00:00:00Z","user_metadata":{"full_name":"Google Guest"}}
        token={"access_token":"test-access","refresh_token":"test-refresh","user":user}
        h={"X-IKM-Customer":"1"}
        secure=TestClient(main.app,base_url="https://ikm-lodge-staging.onrender.com")
        env={"LODGE_MODE":"production","SUPABASE_URL":"https://test.supabase.co","SUPABASE_SERVER_KEY":"test-server","SUPABASE_PUBLISHABLE_KEY":"test-public"}
        with patch.dict(os.environ,env),patch.object(main,"http",new_callable=AsyncMock) as remote:
            remote.return_value=(200,{"external":{"google":False}})
            self.assertEqual(secure.post("/api/customer/google/start",headers=h).status_code,503)
            self.assertEqual(secure.post("/api/customer/google/start").status_code,403)
            self.assertEqual(secure.post(main.GOOGLE_PATH,json={"code":"fake"},headers=h).status_code,401)
            remote.return_value=settings
            r=secure.post("/api/customer/google/start",headers=h)
            self.assertEqual(r.status_code,200,r.text)
            verifier=secure.cookies.get(main.GOOGLE_COOKIE)
            self.assertIn("HttpOnly",r.headers["set-cookie"]);self.assertIn("Secure",r.headers["set-cookie"])
            self.assertNotIn(verifier,r.text)
            q=parse_qs(urlparse(r.json()["url"]).query)
            self.assertEqual(q["provider"],["google"])
            self.assertEqual(q["redirect_to"],["https://ikm-lodge-staging.onrender.com/?auth=google"])
            self.assertEqual(q["code_challenge_method"],["s256"])
            self.assertEqual(q["code_challenge"],[base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")])
            remote.return_value=(200,{**token,"user":{**user,"email_confirmed_at":None}})
            self.assertEqual(secure.post(main.GOOGLE_PATH,json={"code":"fake"},headers=h).status_code,403)
            remote.return_value=(200,token)
            r=secure.post(main.GOOGLE_PATH,json={"code":"one-time-code"},headers=h)
            self.assertEqual(r.status_code,200,r.text)
            self.assertEqual(remote.call_args.args[1],"https://test.supabase.co/auth/v1/token?grant_type=pkce")
            self.assertEqual(remote.call_args.args[4],{"auth_code":"one-time-code","code_verifier":verifier})
            self.assertEqual(r.json()["user"]["name"],"Google Guest")
            self.assertNotIn("refresh_token",r.json());self.assertEqual(secure.cookies.get(main.CUSTOMER_COOKIE),"test-refresh")
            self.assertIsNone(secure.cookies.get(main.GOOGLE_COOKIE))
            self.assertEqual(secure.post(main.GOOGLE_PATH,json={"code":"fake"},headers=h).status_code,401)
    def test_assistant_and_fail_closed(self):
        r=self.client.post("/api/assistant",json={"message":"Which rooms have ensuite?"})
        self.assertEqual(r.status_code,200); self.assertEqual(r.json()["mode"],"guided"); self.assertIn("en-suite",r.json()["answer"])
        os.environ.pop("LODGE_MODE",None)
        self.assertEqual(self.client.get("/api/rooms").status_code,503)

if __name__=="__main__": unittest.main()
