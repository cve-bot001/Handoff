#!/usr/bin/env python3
"""求购接口专项。使用独立的初始种子库，运行后会留下求购和聊天。"""
from concurrent.futures import ThreadPoolExecutor

from smoke_api import call, client


def request(session, method, path, body=None, expected=200):
  status, payload = call(session, method, '/api/' + path, body)
  if status != expected:
    raise AssertionError((method, path, expected, status, payload))
  return payload['data']


def login(phone):
  session = client()
  request(session, 'POST', 'auth/login', {'phone': phone, 'password': '123456'})
  return session


def chat(session, want_id):
  return request(session, 'POST', 'conversations/open', {'wantId': want_id})['convId']


def main():
  guest, owner, unverified = client(), login('13812340000'), login('15112348802')
  sellers = [login(phone) for phone in ['13912342210', '13712345531', '13612340000', '13512343367']]
  seller = sellers[0]
  only_free = 'goods?status=onSale&maxPrice=0&excludeMine=true'
  assert [g['id'] for g in request(guest, 'GET', only_free)['items']] == ['G15']
  assert request(sellers[1], 'GET', only_free)['total'] == 0
  assert request(owner, 'GET', 'goods?status=onSale&minPrice=25&maxPrice=25')['items'][0]['id'] == 'G05'
  page = request(guest, 'GET', 'goods?status=onSale&maxPrice=25&sort=priceAsc&size=1&page=2')
  assert page['total'] == 2 and page['items'][0]['id'] == 'G05' and not page['hasMore']
  for bad in ['minPrice=-1', 'maxPrice=0.005', 'minPrice=30&maxPrice=10', 'minPrice=unknown']:
    request(guest, 'GET', 'goods?' + bad, expected=400)
  print('[PASS] 在售预算边界、零元、本人排除、翻页与排序')

  assert chat(owner, 'W01') == 'V03'
  request(guest, 'POST', 'wants', {'title': '求购一本高数'}, 401)
  request(unverified, 'POST', 'wants', {'title': '求购一本高数'}, 403)
  request(unverified, 'POST', 'conversations/open', {'wantId': 'W02'}, 403)
  request(owner, 'POST', 'conversations/open', {'wantId': 'W03'}, 409)
  request(owner, 'POST', 'conversations/open', {'wantId': 'missing'}, 404)
  for bad in [{'rangeMin': -1}, {'rangeMin': 30, 'rangeMax': 20}, {'rangeMax': 0.005},
              {'rangeMax': 100000000}, {'title': '   夹灯   '}, {'description': '字' * 201}]:
    request(owner, 'POST', 'wants', {'title': '求购充电夹灯', **bad}, 400)
  print('[PASS] 历史话题、发布权限和求购字段校验')

  form = {'title': '求购充电夹灯', 'rangeMax': 0, 'description': '  能调光  '}
  row = request(owner, 'POST', 'wants', form)
  wid = row['id']
  assert row['mine'] and row['open'] and row['rangeMin'] is None
  assert row['rangeMax'] == 0 and '¥0' in row['rangeText'] and row['description'] == '能调光'

  def public():
    return next(w for w in request(guest, 'GET', 'wants') if w['id'] == wid)

  assert public()['description'] == '能调光' and not public()['mine']
  endpoint = 'wants/' + wid + '/status'
  request(guest, 'PUT', endpoint, {'open': False}, 401)
  request(seller, 'PUT', endpoint, {'open': False}, 403)
  request(owner, 'PUT', endpoint, {}, 400)
  request(owner, 'PUT', 'wants/missing/status', {'open': False}, 404)
  request(owner, 'POST', 'conversations/open', {'wantId': wid}, 400)
  print('[PASS] 公开说明、零元预算与求购所有权')

  with ThreadPoolExecutor(max_workers=8) as pool:
    posts = list(pool.map(lambda s: request(s, 'POST', 'wants', {'title': form['title']}), sellers))
    assert len({w['id'] for w in posts}) == len(sellers)
    assert all(w['description'] is None and w['rangeText'] == '价格面议' for w in posts)
    convs = list(pool.map(lambda s: chat(s, wid), sellers + sellers))
    assert len(set(convs)) == len(sellers) and convs[:4] == convs[4:]
    assert public()['responders'] == 0
    room = 'conversations/' + convs[0] + '/messages'
    context = request(seller, 'GET', room)
    assert context['head']['wantId'] == wid and context['want'] == {
      'rangeText': row['rangeText'], 'description': '能调光', 'open': True,
      'mine': False, 'title': form['title']}
    request(seller, 'POST', 'conversations/' + convs[0] + '/bargain', {'price': 0.001}, 400)
    assert public()['responders'] == 0
    request(owner, 'POST', room, {'text': '请问成色如何？'})
    assert public()['responders'] == 0
    list(pool.map(lambda i: request(seller, 'POST', room, {'text': '响应' + str(i)}), range(4)))
    assert public()['responders'] == 1
    room2 = '/api/conversations/' + convs[1]
    offers = list(pool.map(lambda i: call(sellers[1], 'POST', room2 + '/bargain', {'price': i})[0], range(6)))
    assert sorted(offers) == [200, 200, 200, 409, 409, 409], offers
    messages = request(owner, 'GET', 'conversations/' + convs[1] + '/messages')['messages']
    assert [m['round'] for m in messages] == [1, 2, 3]
    assert public()['responders'] == 2
    goods_chats = list(pool.map(lambda _: request(owner, 'POST', 'conversations/open', {'goodsId': 'G01'}), range(6)))
    assert len({c['convId'] for c in goods_chats}) == 1
    mixed_id = request(owner, 'POST', 'wants', {'title': '宿舍折叠收纳箱'})['id']
    rooms = list(pool.map(lambda s: chat(s, mixed_id), sellers))

    def respond(i):
      user = i % len(sellers)
      base = 'conversations/' + rooms[user]
      if i < len(sellers):
        return request(sellers[user], 'POST', base + '/bargain', {'price': i})
      return request(sellers[user], 'POST', base + '/messages', {'text': '有一个可以出'})

    results = list(pool.map(respond, range(2 * len(sellers))))
    assert len({r['id'] for r in results}) == 2 * len(sellers)
    mixed = next(w for w in request(guest, 'GET', 'wants') if w['id'] == mixed_id)
    assert mixed['responders'] == len(sellers)
  print('[PASS] 并发发布、并发开聊、首次发言与首次出价去重')

  second = request(owner, 'POST', 'wants', form)
  second_chat = chat(seller, second['id'])
  assert second_chat != convs[0]
  assert not request(seller, 'GET', 'conversations/' + second_chat + '/messages')['messages']
  for _ in range(2):
    request(owner, 'PUT', endpoint, {'open': False})
  assert not public()['open']
  assert not request(seller, 'GET', room)['want']['open']
  request(seller, 'POST', 'conversations/open', {'wantId': wid}, 409)
  request(seller, 'POST', room, {'text': '谢谢，已知悉'})
  assert len(request(owner, 'GET', room)['messages']) == 6
  request(seller, 'PUT', endpoint, {'open': True}, 403)
  request(owner, 'PUT', endpoint, {'open': True})
  assert public()['open'] and chat(seller, wid) == convs[0] and public()['responders'] == 2
  request(unverified, 'PUT', 'wants/W01/status', {'open': False})
  request(unverified, 'PUT', 'wants/W01/status', {'open': True}, 403)
  print('[PASS] 同名求购分会话、关闭幂等、旧聊天保留和重新开放')


if __name__ == '__main__':
  main()
