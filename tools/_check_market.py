#!/usr/bin/env python3
"""Use the isolated seed database. All business changes use the public HTTP API."""
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import time
import urllib.error
from check_photo import upload

from _check_demand import client, request, login, chat
from smoke_api import BASE, MEET_AT, call
from check_env import mysql


def post(opener, path, body=None, expected=200):
  return request(opener, "POST", path, body or {}, expected)


def get(opener, path, expected=200):
  return request(opener, "GET", path, expected=expected)


def goods(seller, title, amount, **kwargs):
  url = upload(seller, BASE)
  payload = {"cat": "CAT-DORM", "title": title, "description": "毕业自用，实物照片见详情",
             "price": amount, "tag": "小家电", "images": [url], **kwargs}
  card = post(seller, "goods", payload)["card"]
  assert card["status"] == "onSale", card
  return card["id"], payload


def order_body(gid, offer_id=None):
  return {"goodsId": gid, "meetPlace": "图书馆一楼大厅", "meetAt": MEET_AT, "offerId": offer_id}


def market():
  return get(client(), "market?days=7")


def complete(buyer, seller, oid):
  result = post(buyer, f"orders/{oid}/pay", {"method": "campus"})
  assert result["success"]
  with ThreadPoolExecutor(max_workers=2) as pool:
    replies = list(pool.map(lambda user: post(user, f"orders/{oid}/confirm"), (seller, buyer)))
  assert sorted(o["status"] for o in replies) == ["done", "pendingReceive"]
  assert get(buyer, f"orders/{oid}")["status"] == "done"


def check_report():
  for days in (7, 30, 90):
    report = get(client(), f"market?days={days}")
    assert len(report["daily"]) == days
    assert report["daily"][-1]["date"] == report["end"] == report["today"]
    assert sum(d["count"] for d in report["daily"]) == report["count"]
    assert sum(c["count"] for c in report["categories"]) == report["count"]
  for query in ("days=0", "days=8", "days=-7", "anchor=arbitrary", "days=x"):
    get(client(), "market?" + query, 400)
  history = get(client(), "market?days=30&anchor=latest")
  assert history["end"] == history["lastDay"] and history["count"] >= 1
  assert sum(c["available"] for c in history["categories"]) == get(client(), "goods?status=onSale")["total"]
  print("[PASS] 统计时间范围、逐日补零、分类合计、历史区间、当前库存")


def check_photos(seller, buyer):
  try:
    upload(seller, BASE, b"not an image")
    raise AssertionError("invalid file accepted")
  except urllib.error.HTTPError as exc:
    assert exc.code == 400
  url, another = upload(seller, BASE), upload(seller, BASE)
  body = {"title": "实拍护眼台灯", "description": "灯座有一处浅划痕", "price": 58.99,
          "cat": "CAT-DORM", "tag": "小家电", "images": [url, another]}
  post(buyer, "goods", body, 400)
  post(seller, "goods", {**body, "images": ["/uploads/g/unavailable.png"]}, 400)
  post(seller, "goods/G01/images", {"images": "not a list"}, 400)
  get(client(), "goods?status=pendingReview", 400)
  get(client(), "goods?status=deleted", 400)
  assert get(client(), "goods?page=2147483647")["items"] == []
  point = {"imageUrl": url, "x": 0, "y": 10000, "note": "左下角浅划痕"}
  for wrong in ({"imageUrl": "https://example.org/other.png"}, {"x": -1}, {"y": 10001},
                {"x": None}, {"x": 1.7}, {"note": " "}, {"note": "痕" * 81}):
    post(seller, "goods", {**body, "markers": [{**point, **wrong}]}, 400)
  post(seller, "goods", {**body, "markers": [point] * 4}, 400)
  gid = post(seller, "goods", {**body, "markers": [point]})["card"]["id"]
  assert get(buyer, "goods/" + gid)["markers"] == [point]
  request(seller, "PUT", "goods/" + gid, body)
  assert get(buyer, "goods/" + gid)["markers"] == [point]
  request(seller, "PUT", "goods/" + gid, {**body, "images": [another]})
  assert not get(buyer, "goods/" + gid)["markers"]
  print("[PASS] 实拍标注边界、路径、数量、跨账号回读及移除照片清理")
  return gid


def check_deal(buyer, seller, other, gid):
  before = market()
  cid = post(buyer, "conversations/open", {"goodsId": gid})["convId"]
  route = f"conversations/{cid}/bargain"
  post(buyer, route, {"price": 59}, 400)
  first = post(buyer, route, {"price": 21.99})
  mid = post(buyer, route, {"price": 31.99})["id"]
  assert first["offer"]["usable"]
  post(seller, f"{route}/{first['id']}/accept", expected=409)
  accept = f"{route}/{mid}/accept"
  body = {**order_body(gid, mid), "amount": 0, "price": 0}
  post(buyer, accept, expected=403)
  post(other, accept, expected=403)
  post(buyer, "orders", body, 409)
  post(seller, accept)
  post(seller, accept, expected=409)
  post(other, "orders", body, 403)
  post(buyer, "orders", order_body("G01", mid), 403)
  with ThreadPoolExecutor(max_workers=6) as pool:
    replies = list(pool.map(lambda _: call(buyer, "POST", "/api/orders", body), range(6)))
  assert sorted(code for code, _ in replies) == [200, 409, 409, 409, 409, 409], replies
  order = next(r["data"] for code, r in replies if code == 200)
  assert order["amount"] == 31.99, order
  oid = order["id"]
  assert market()["count"] == before["count"]
  fail = post(buyer, f"orders/{oid}/pay", {"method": "mock_fail"}, 402)
  assert fail["success"] is False and fail["order"]["status"] == "pendingPay"
  complete(buyer, seller, oid)
  after = market()
  assert after["count"] == before["count"] + 1
  assert after["daily"][-1]["count"] == before["daily"][-1]["count"] + 1
  assert Decimal(str(after["amount"])) - Decimal(str(before["amount"])) == Decimal("31.99")
  assert get(seller, f"conversations/{cid}/messages")["messages"][-1]["offer"]["orderId"] == oid
  assert [p["status"] for p in get(buyer, f"orders/{oid}/payments")].count("settled") == 1
  print("[PASS] 买家出价、卖家同意、越权与改价拦截、六路并发核销、失败重试、并发确认与统计联动")


def check_alert(buyer, seller, other):
  form = {"title": "求购同济高数第七版上册", "rangeMin": 30, "rangeMax": 35}
  w = post(buyer, "wants", form)
  base = "me/wants/" + w["id"]
  url = base + "/matches"
  action = base + "/alert"
  get(client(), url, 401)
  get(other, url, 403)
  preview = get(buyer, url)
  ids = [i["id"] for i in preview["items"]]
  assert "G01" in ids and not preview["enabled"], preview
  switch = {"revision": preview["revision"], "enabled": True}
  request(other, "PUT", action, switch, 403)
  request(buyer, "PUT", action, {"enabled": True}, 400)
  request(buyer, "PUT", action, {**switch, "revision": 999}, 409)
  with ThreadPoolExecutor(max_workers=3) as pool:
    replies = list(pool.map(lambda _: request(buyer, "PUT", action, switch), range(3)))
  assert all(r["enabled"] for r in replies)
  assert next(row for row in get(other, "wants") if row["id"] == w["id"])["alertEnabled"] is False
  second = post(buyer, "wants", form)["id"]
  request(buyer, "PUT", f"me/wants/{second}/alert", switch)
  for who, title, amount in [(seller, "同济高等数学第八版上册", 30), (seller, "同济高数第7版上下册", 35.01),
                              (buyer, "同济高数第7版上册", 30)]:
    goods(who, title, amount, cat="CAT-BOOK", tag="高数")
  west = login("15112348802")
  post(west, "auth/verify", {"studentNo": "20261229"})
  goods(west, "同济高数第7版上册", 30, cat="CAT-BOOK", tag="高数")
  assert [g["id"] for g in get(buyer, url)["items"]] == ids
  gid, _ = goods(seller, "同济高等数学第7版上下册", 30, cat="CAT-BOOK", tag="高数")
  assert get(buyer, url)["items"][0]["id"] == gid

  def notices():
    return [n["text"] for n in get(buyer, "me/notices") if "到货提醒" in n["text"]]

  deadline = time.monotonic() + 35
  while not notices() and time.monotonic() < deadline:
    time.sleep(0.6)
  assert len(notices()) == 1 and gid in notices()[0], notices()
  assert mysql("SELECT COUNT(*) FROM want_alert_seen WHERE user_id='U01' AND notified=1") == "1"
  request(buyer, "PUT", action, {**switch, "enabled": False})
  assert not get(buyer, url)["enabled"]
  request(buyer, "PUT", "wants/" + second, {**form, "rangeMin": 32})
  assert not get(buyer, f"me/wants/{second}/matches")["enabled"]
  request(buyer, "PUT", f"me/wants/{second}/alert", switch, 409)
  request(buyer, "PUT", action, switch)
  post(buyer, "wants/" + w["id"] + "/close")
  get(buyer, url, 409)
  request(buyer, "PUT", "wants/" + w["id"] + "/status", {"open": True})
  assert not get(buyer, url)["enabled"] and len(notices()) == 1
  print("[PASS] 订阅归属、版本、校区、预算、本人排除、开启基线、多求购去重与自动停订")


def check_want_order(buyer, seller, other):
  wid = post(buyer, "wants", {"title": "求购充电夹灯", "rangeMax": 45})["id"]
  base = "conversations/" + chat(seller, wid) + "/bargain"
  gid, body = goods(seller, "寝室充电夹灯", 45)
  post(buyer, base, {"goodsId": gid, "price": 25}, 403)
  post(seller, base, {"goodsId": "G15", "price": 25}, 403)
  ref = post(seller, base, {"price": 25})
  post(buyer, "orders", order_body(gid, ref["id"]), 404)
  stale = post(seller, base, {"goodsId": gid, "price": 25})
  request(seller, "PUT", "goods/" + gid, {**body, "price": 43})
  post(buyer, "orders", order_body(gid, stale["id"]), 409)
  valid = post(seller, base, {"goodsId": gid, "price": 29})
  spare, _ = goods(other, "充电夹灯可调光", 43)
  alt = post(other, "conversations/" + chat(other, wid) + "/bargain", {"goodsId": spare, "price": 33})
  bodies = [order_body(gid, valid["id"]), order_body(spare, alt["id"])]
  with ThreadPoolExecutor(max_workers=2) as pool:
    replies = list(pool.map(lambda b: call(buyer, "POST", "/api/orders", b), bodies))
  assert sorted(code for code, _ in replies) == [200, 409], replies
  i = next(i for i in range(2) if replies[i][0] == 200)
  first = replies[i][1]["data"]
  assert first["amount"] == [29, 33][i]
  post(buyer, "orders/" + first["id"] + "/cancel", {"reason": "重新约时间"})
  post(buyer, "orders", bodies[i], 409)
  remaining = post(buyer, "orders", bodies[1-i])
  assert next(x for x in get(buyer, "wants") if x["id"] == wid)["open"]
  complete(buyer, [seller, other][1-i], remaining["id"])
  assert not next(x for x in get(buyer, "wants") if x["id"] == wid)["open"]
  print("[PASS] 参考报价、实物归属、改价失效、同求购双商品并发、取消防重放、成交关闭")


def check_reference(buyer, seller):
  before = market()
  for price in (12, 20, 99, 0):
    gid, _ = goods(seller, "宿舍折叠整理箱", price, tag="收纳")
    order = post(buyer, "orders", order_body(gid))
    complete(buyer, seller, order["id"])
  report = market()
  assert report["count"] == before["count"] + 4 and report["gifts"] == before["gifts"] + 1
  ref = next(v for v in report["references"] if v["categoryId"] == "CAT-DORM" and v["tag"] == "收纳")
  assert ref["samples"] == 3 and ref["median"] == 20
  print("[PASS] 三笔付费成交及一笔赠送，参考价采用付费成交中位数")


def main():
  buyer, seller, other = map(login, ("13812340000", "13912342210", "13712345531"))
  check_report()
  gid = check_photos(seller, buyer)
  check_deal(buyer, seller, other, gid)
  check_alert(buyer, seller, other)
  check_want_order(buyer, seller, other)
  check_reference(buyer, seller)


if __name__ == "__main__":
  main()
