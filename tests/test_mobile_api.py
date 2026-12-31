import os,unittest
from unittest.mock import patch,AsyncMock
from uuid import uuid4
from datetime import datetime,timezone
from fastapi.testclient import TestClient
from src import main
class MobileApiTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(main.app);self.uid=str(uuid4());self.actor={"id":self.uid,"name":"Cashier","role":"cashier"}
        self.env={"LODGE_MODE":"production","MOBILE_OPERATIONS_ENABLED":"true"}
    def fake(self):
        fake=AsyncMock()
        fake.customer_login.return_value={"access_token":"test-token"}
        fake.customer_user.return_value={"id":self.uid,"email_confirmed_at":"2026-01-01"}
        async def call(path,*args):
            if path.endswith("lodge_mobile_actor"):return self.actor
            if path.endswith("lodge_mobile_snapshot"):return {"actor":self.actor}
            return {"ok":True}
        fake.call.side_effect=call;return fake
    def test_disabled_default(self):
        with patch.dict(os.environ,{"MOBILE_OPERATIONS_ENABLED":"false"}):
            self.assertFalse(self.client.get("/api/mobile/health").json()["enabled"])
            self.assertEqual(self.client.post("/api/mobile/login",json={"email":"staff@example.test","password":"test-secret"}).status_code,503)
    def test_identity_and_roles(self):
        fake=self.fake()
        with patch.dict(os.environ,self.env),patch.object(main,"SupabaseStore",return_value=fake):
            self.assertEqual(self.client.get("/api/mobile/snapshot").status_code,401)
            login=self.client.post("/api/mobile/login",json={"email":"staff@example.test","password":"test-secret"})
            self.assertEqual(login.status_code,200);self.assertEqual(login.json()["actor"],self.actor)
            headers={"Authorization":"Bearer test-token"}
            self.assertEqual(self.client.get("/api/mobile/snapshot",headers=headers).status_code,200)
            base={"id":str(uuid4()),"captured_at":datetime.now(timezone.utc).isoformat()}
            self.assertEqual(self.client.post("/api/mobile/operations",headers=headers,json={**base,"kind":"room_add","data":{}}).status_code,403)
            self.assertEqual(self.client.post("/api/mobile/operations",headers=headers,json={**base,"kind":"receipt_record","data":{"invoice_id":str(uuid4()),"amount_cents":0,"method":"cash"}}).status_code,422)
            r=self.client.post("/api/mobile/operations",headers=headers,json={**base,"kind":"receipt_record","data":{"invoice_id":str(uuid4()),"amount_cents":500,"method":"cash","payment_ref":""}})
            self.assertEqual(r.status_code,200)
            args=fake.call.call_args.args;self.assertEqual(args[2]["p_actor"],self.uid);self.assertEqual(args[2]["p_id"],base["id"])
            self.assertEqual(self.client.post("/api/mobile/operations",headers=headers,json={**base,"kind":"receipt_record","actor":str(uuid4()),"data":{}}).status_code,422)
            self.assertEqual(self.client.post("/api/mobile/fiscal/test-status",headers=headers).status_code,403)
            self.actor["role"]="owner"
            self.assertEqual(self.client.post("/api/mobile/fiscal/test-status",headers=headers).status_code,503)
            self.assertFalse(self.client.get("/api/mobile/fiscal/status",headers=headers).json()["live"])
            fake.customer_user.return_value={"id":self.uid,"email_confirmed_at":None}
            self.assertEqual(self.client.get("/api/mobile/snapshot",headers=headers).status_code,403)
