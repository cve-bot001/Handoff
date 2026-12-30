"""Upload real test fixtures through the same multipart route as the publish form."""
from pathlib import Path
import json
import urllib.request


def upload(opener, base, content=None):
  boundary = "HandoffCourseIntegration"
  body = (("--" + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="goods.png"\r\n'
           'Content-Type: image/png\r\n\r\n').encode()
          + (content if content is not None else Path(__file__).with_name("fixture-item.png").read_bytes())
          + ("\r\n--" + boundary + "--\r\n").encode())
  req = urllib.request.Request(base + "/api/uploads", data=body, headers={
    "Accept": "application/json", "Content-Type": "multipart/form-data; boundary=" + boundary})
  with opener.open(req, timeout=10) as response:
    return json.load(response)["data"]["url"]
