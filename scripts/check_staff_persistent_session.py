#!/usr/bin/env python3
"""Security tests for actual staff custody and endpoint, no network or live accounts."""
import base64
import json
import os
import sys
import unittest
from pathlib import Path
from copy import deepcopy

os.environ.setdefault("AWS_DEFAULT_REGION","us-east-1")
os.environ.setdefault("AWS_ACCESS_KEY_ID","synthetic")
os.environ.setdefault("AWS_SECRET_ACCESS_KEY","synthetic")
os.environ.setdefault("AWS_EC2_METADATA_DISABLED","true")
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"amplify/functions/shared"))
from lambda_utils import staff_session as s
from botocore.exceptions import ClientError

NOW=1800000000
def jwt(kind,subject="fixture",family="family",auth=NOW-100,**extra):
    payload=dict(iss="https://cognito-idp.us-east-1.amazonaws.com/"+s.POOL,
                 token_use=kind,sub=subject,origin_jti=family,auth_time=auth,exp=NOW+3600)
    payload.update(dict(client_id=s.CLIENT,username="staff") if kind=="access" else
                   {"aud":s.CLIENT,"cognito:username":"staff"})
    payload.update(extra)
    return "e30."+base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")+".fixture"
class Table:
    def __init__(self):self.rows={}
    def get_item(self,Key,ConsistentRead):
        assert ConsistentRead is True
        return {"Item":deepcopy(self.rows.get(Key["sidHash"]))}
    def put_item(self,Item,ConditionExpression):
        assert ConditionExpression=="attribute_not_exists(sidHash)"
        assert Item["sidHash"] not in self.rows
        self.rows[Item["sidHash"]]=deepcopy(Item)
    def update_item(self,Key,UpdateExpression,ConditionExpression,ExpressionAttributeValues=None):
        row=self.rows[Key["sidHash"]]
        v=ExpressionAttributeValues or {}
        if UpdateExpression.startswith("SET revokedAt"):
            row.setdefault("revokedAt",v[":now"])
        elif UpdateExpression=="REMOVE refreshRef":
            assert row.get("revokedAt");row.pop("refreshRef",None)
        else:
            if row.get("revokedAt") or row["absoluteExpiresAt"]<=v[":now"] or row["idleExpiresAt"]<=v[":now"] or row["refreshRef"]!=v[":ref"]:
                raise ClientError({"Error":{"Code":"ConditionalCheckFailedException"}},"UpdateItem")
            row.update(lastSeenAt=v[":now"],idleExpiresAt=v[":idle"])
class Kms:
    def __init__(self):self.map={}
    def encrypt(self,KeyId,Plaintext,EncryptionContext):
        assert KeyId==s.KEY and EncryptionContext==s.CONTEXT
        c=("cipher-"+str(len(self.map))).encode()
        self.map[c]=Plaintext;return {"CiphertextBlob":c}
    def decrypt(self,KeyId,CiphertextBlob,EncryptionContext):
        assert KeyId==s.KEY and EncryptionContext==s.CONTEXT
        return {"Plaintext":self.map[CiphertextBlob]}
class Cognito:
    def __init__(self):
        self.groups=["Admin"];self.mfa=["SOFTWARE_TOKEN_MFA"];self.family="family";self.revoked=False
        self.subject="fixture";self.failure=False;self.refreshes=0
    def get_user(self,AccessToken):
        return {"Username":"staff","UserAttributes":[{"Name":"sub","Value":s.claims(AccessToken)["sub"]}]}
    def admin_list_groups_for_user(self,**kwargs):
        assert kwargs["UserPoolId"]==s.POOL
        return {"Groups":[{"GroupName":g} for g in self.groups]}
    def admin_get_user(self,**kwargs):
        return {"Enabled":True,"UserMFASettingList":self.mfa}
    def initiate_auth(self,ClientId,AuthFlow,AuthParameters):
        assert ClientId==s.CLIENT and AuthFlow=="REFRESH_TOKEN_AUTH"
        assert AuthParameters=={"REFRESH_TOKEN":"fixture-refresh"}
        self.refreshes+=1
        if self.revoked:raise ClientError({"Error":{"Code":"NotAuthorizedException"}},"InitiateAuth")
        return {"AuthenticationResult":{"AccessToken":jwt("access",self.subject,self.family),"IdToken":jwt("id",self.subject,self.family)}}
    def revoke_token(self,ClientId,Token):
        assert ClientId==s.CLIENT and Token=="fixture-refresh"
        if self.failure:raise ClientError({"Error":{"Code":"TooManyRequestsException"}},"RevokeToken")
        self.revoked=True
def event(cookie="",token=None,origin=s.ORIGIN,header="v1",site="same-origin"):
    h={"origin":origin,"x-wecare-staff-session":header,"content-type":"application/json","sec-fetch-site":site}
    if token:h["authorization"]="Bearer "+token
    return {"headers":h,"cookies":[cookie] if cookie else [],"requestContext":{"http":{"method":"POST"}}}
class Tests(unittest.TestCase):
    def setUp(self):
        self.table=Table();self.provider=Cognito();self.c=s.Custody(self.table,Kms(),self.provider)
    def call(self,action,cookie="",token=None,now=NOW,**extra):
        body={"action":"staff-session-"+action}
        if action=="exchange":body["refreshToken"]="fixture-refresh"
        return s.handle(event(cookie,token,**extra),body,lambda:self.c,now)
    def sign_in(self):
        result=self.call("exchange",token=jwt("access"))
        self.assertEqual(result["statusCode"],200)
        self.assertEqual(result["headers"]["Cache-Control"],"no-store")
        cookie=result["cookies"][0]
        for part in ("__Host-wd_staff=","Secure","HttpOnly","SameSite=Strict","Path=/","Max-Age="):
            self.assertIn(part,cookie)
        self.assertNotIn("Domain=",cookie)
        self.assertNotIn("fixture-refresh",json.dumps(result))
        self.assertNotIn("fixture-refresh",json.dumps(self.table.rows))
        return cookie.split(";")[0]
    def test_restart_and_absolute_deadline(self):
        cookie=self.sign_in()
        row=next(iter(self.table.rows.values()))
        deadline=row["absoluteExpiresAt"]
        self.assertEqual(deadline,NOW-100+s.ABSOLUTE_SECONDS)
        self.assertEqual(self.call("refresh",cookie,now=NOW+3600-1)["statusCode"],200)
        self.assertEqual(row["absoluteExpiresAt"],deadline)
        self.assertEqual(self.call("refresh",cookie,now=deadline)["statusCode"],401)
    def test_origin_and_empty_cookie(self):
        self.assertEqual(self.call("refresh")["statusCode"],401)
        self.assertEqual(self.call("exchange",token=jwt("access"),origin="https://elsewhere.example")["statusCode"],403)
        self.assertEqual(self.call("exchange",token=jwt("access"),header="")["statusCode"],403)
        self.assertEqual(self.call("exchange",token=jwt("access"),site="cross-site")["statusCode"],403)
        self.assertEqual(self.provider.refreshes,0)
    def test_identity_family_roles_mfa(self):
        self.assertEqual(self.call("exchange",token=jwt("access",client_id="foreign"))["statusCode"],401)
        self.assertEqual(self.call("exchange",token=jwt("access",iss="foreign"))["statusCode"],401)
        self.provider.family="other"
        self.assertEqual(self.call("exchange",token=jwt("access"))["statusCode"],401)
        self.provider.family="family";self.provider.groups=["Partner"]
        self.assertEqual(self.call("exchange",token=jwt("access"))["statusCode"],401)
        self.provider.groups=["Admin"];self.provider.mfa=[]
        self.assertEqual(self.call("exchange",token=jwt("access"))["statusCode"],401)
        self.assertEqual(self.table.rows,{})
    def test_logout_and_transient_provider_revocation(self):
        cookie=self.sign_in()
        self.provider.failure=True
        self.assertEqual(self.call("logout",cookie)["statusCode"],503)
        self.assertEqual(self.call("refresh",cookie)["statusCode"],401)
        self.provider.failure=False
        self.assertEqual(self.call("logout",cookie)["statusCode"],200)
        self.assertTrue(self.provider.revoked)
        self.assertNotIn("refreshRef",next(iter(self.table.rows.values())))
    def test_idle_expiry(self):
        cookie=self.sign_in()
        self.assertEqual(self.call("refresh",cookie,now=NOW+s.IDLE_SECONDS)["statusCode"],401)
    def test_role_removed_after_restart(self):
        cookie=self.sign_in();self.provider.groups=[]
        self.assertEqual(self.call("refresh",cookie)["statusCode"],401)
        self.assertTrue(self.provider.revoked)
    def test_no_browser_refresh_custody_return(self):
        cookie=self.sign_in()
        self.assertEqual(set(json.loads(self.call("refresh",cookie)["body"])),{"accessToken","idToken","expiresAt"})
if __name__=="__main__":unittest.main()
