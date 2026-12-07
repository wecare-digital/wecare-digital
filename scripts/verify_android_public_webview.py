"""Actual WebView smoke test, only on a dedicated, isolated QA emulator."""
import json, os, re, subprocess, time
import xml.etree.ElementTree as ET
from pathlib import Path
app=os.environ["WECARE_PUBLIC_APP_ID"]
assert app not in ("wecare.digital","digital.wecare.stackcrm")
assert re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+",app)
def adb(*args):
    return subprocess.check_output(["adb",*args],text=True,timeout=30).strip()
assert adb("shell","getprop","ro.kernel.qemu")=="1"
assert os.environ.get("WECARE_NATIVE_QA_ISOLATED")=="yes"
def nodes():
    adb("shell","uiautomator","dump","/sdcard/wecare-qa.xml")
    return ET.fromstring(adb("shell","cat","/sdcard/wecare-qa.xml")).iter("node")
def wait_for(predicate):
    deadline=time.monotonic()+30
    while time.monotonic()<deadline:
        for n in nodes():
            if predicate(n.attrib): return n.attrib
        time.sleep(.5)
    raise AssertionError("Expected actual WebView node not found")
def label(n): return n.get("text","")+" "+n.get("content-desc","")
def tap(n):
    x1,y1,x2,y2=map(int,re.findall(r"\d+",n["bounds"]))
    adb("shell","input","tap",str((x1+x2)//2),str((y1+y2)//2))
activity=adb("shell","cmd","package","resolve-activity","--brief",app).splitlines()[-1]
assert activity.startswith(app+"/")
adb("shell","am","force-stop",app)
start=time.monotonic()
launch=adb("shell","am","start","-W","-n",activity)
wait_for(lambda n:n.get("class")=="android.webkit.WebView")
menu=wait_for(lambda n:"Open navigation" in label(n))
ready=round((time.monotonic()-start)*1000)
tap(menu)
tap(wait_for(lambda n:"Search navigation" in label(n)))
wait_for(lambda n:n.get("focused")=="true" and ("Search navigation" in label(n) or n.get("class")=="android.widget.EditText"))
assert re.search(r"mInputShown=true|isInputViewShown=true|mShowRequested=true",adb("shell","dumpsys","input_method"))
adb("shell","input","text","Visa")
wait_for(lambda n:"Visa" in label(n))
adb("shell","input","keyevent","4")
time.sleep(.6)
if any("Search navigation" in label(n.attrib) for n in nodes()):
    adb("shell","input","keyevent","4")
wait_for(lambda n:"Open navigation" in label(n))
assert not any("Search navigation" in label(n.attrib) for n in nodes())
assert app in adb("shell","dumpsys","activity","activities")
out=Path("native-qa-evidence");out.mkdir(exist_ok=True)
(out/"android-webview.json").write_text(json.dumps({"launch":launch,"webViewReadyPollingMs":ready,"actualWebView":True,"keyboard":True,"backClosedMenu":True,"physicalDevice":False},indent=2))
with (out/"android-webview.png").open("wb") as f:
    subprocess.run(["adb","exec-out","screencap","-p"],stdout=f,check=True,timeout=30)
