"""UI tests for index.html, run with:  python3 tests/ui_test.py
Needs Playwright for Python and Chrome/Chromium (set CHROME_PATH if not at /usr/bin/google-chrome).
The Apps Script API is replaced by a fake window.fetch with made-up data (the repo is public)."""
import datetime
import functools
import http.server
import json
import os
import sys
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
THIS_YEAR = datetime.date.today().year


SERVER = {'down': False}   # True = the web server drops every request, like having no network


def serve_repo():
    """Serve the repo at http://127.0.0.1:<port>/VanBiz/ (a real origin, so the service worker can run)."""
    top = tempfile.mkdtemp()
    os.symlink(ROOT, os.path.join(top, 'VanBiz'))

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def handle_one_request(self):
            if SERVER['down']:
                self.close_connection = True
                return
            super().handle_one_request()

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=top))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return 'http://127.0.0.1:%d/VanBiz/' % server.server_address[1]


BASE = None
PNG_1PX = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000'
                        '1f15c4890000000d49444154789c6360f8cfc0f01f0005000201e5273f10'
                        '0000000049454e44ae426082')

PETS = [
    {'id': 'pa', 'name': 'Mochi', 'category': 'Cat', 'serviceTypes': ['Boarding'], 'totalRevenue': 100,
     'newestJobDate': '2026-12-01', 'newestJobPrice': 100, 'sortDateKey': '2026-12-01', 'byType': {}, 'image': '',
     'owner': 'Ann', 'location': '100 Fake St', 'room': '304', 'sheetNote': 'Buzz 1111 lockbox 0000',
     'note': '🕒 ช่วงเวลา: Morning',
     'careDetail': {'logId': 'log1', 'addressUnit': '100 Fake St. Buzz 2222', 'timeOfDay': 'Morning', 'photos': {}}},
    {'id': 'pb', 'name': 'Tofu', 'category': '', 'serviceTypes': ['Dropin Visit'], 'totalRevenue': 50,
     'newestJobDate': '2026-11-01', 'newestJobPrice': 50, 'sortDateKey': '2026-11-01', 'byType': {}, 'image': '',
     'owner': 'Ben', 'location': '', 'room': '12 Test Ave', 'sheetNote': 'Gate code 4321', 'note': 'Gate code 4321', 'careDetail': {}},
    {'id': 'pc', 'name': 'Kumo', 'category': 'Cat', 'serviceTypes': [], 'totalRevenue': 0,
     'newestJobDate': '', 'newestJobPrice': 0, 'sortDateKey': '1970-01-01', 'byType': {}, 'image': '',
     'owner': 'Cid', 'location': 'Fake Ave', 'room': '', 'note': 'legacy summary',
     'careDetail': {'logId': 'log3', 'addressUnit': 'C care address', 'photos': {}}},  # old server data: no sheetNote key
]
JOBS = {
    'pa': [{'jobId': 'ja1', 'petId': 'pa', 'type': 'Boarding', 'sessions': 12, 'startDate': '2026-12-01', 'endDate': '2026-12-12',
            'price': 100, 'tip': 0, 'pickupPrice': 0, 'cost': 0, 'source': '', 'note': 'JOB-OF-A', 'netTotal': 100}],
    'pb': [{'jobId': 'jb1', 'petId': 'pb', 'type': 'Dropin Visit', 'sessions': 3, 'startDate': '2026-11-01', 'endDate': '2026-11-03',
            'price': 50, 'tip': 0, 'pickupPrice': 0, 'cost': 0, 'source': '', 'note': 'JOB-OF-B', 'netTotal': 50}],
}

def day(n):
    return (datetime.date.today() + datetime.timedelta(days=n)).isoformat()


# Kumo (owner Cid) stays in BR1 from today 14:00 to day+2 11:00; Mochi has a stay with no room yet
JOBS['pc'] = [{'jobId': 'jk1', 'petId': 'pc', 'type': 'Boarding', 'sessions': 3, 'startDate': day(0), 'endDate': day(2),
               'price': 90, 'tip': 0, 'pickupPrice': 0, 'cost': 0, 'source': '', 'note': 'ROOM-STAY', 'netTotal': 90,
               'room': 'BR1', 'checkInTime': '14:00', 'checkOutTime': '11:00'}]
JOBS['pa'] = JOBS['pa'] + [{'jobId': 'ja2', 'petId': 'pa', 'type': 'Boarding', 'sessions': 3, 'startDate': day(-1), 'endDate': day(1),
                            'price': 60, 'tip': 0, 'pickupPrice': 0, 'cost': 0, 'source': '', 'note': 'NO-ROOM-YET', 'netTotal': 60,
                            'room': '', 'checkInTime': '', 'checkOutTime': ''}]
ROOMS = {
    'rooms': [{'name': 'BR1', 'open': True, 'note': ''}, {'name': 'BR2', 'open': True, 'note': ''}, {'name': 'LV', 'open': False, 'note': ''}],
    'closures': [{'closureId': 'cl1', 'room': 'BR2', 'startDate': day(3), 'startTime': '09:00', 'endDate': day(4), 'endTime': '18:00', 'reason': 'AC-REPAIR'}],
    'bookings': [
        {'jobId': 'jk1', 'petId': 'pc', 'petName': 'Kumo', 'owner': 'Cid', 'room': 'BR1',
         'startDate': day(0), 'startTime': '14:00', 'endDate': day(2), 'endTime': '11:00'},
        {'jobId': 'ja2', 'petId': 'pa', 'petName': 'Mochi', 'owner': 'Ann', 'room': '',
         'startDate': day(-1), 'startTime': '', 'endDate': day(1), 'endTime': ''},
        {'jobId': 'ja1', 'petId': 'pa', 'petName': 'Mochi', 'owner': 'Ann', 'room': '',   # ended yesterday, still on screen
         'startDate': day(-2), 'startTime': '', 'endDate': day(-1), 'endTime': ''},
    ]}
PRODUCTS = [{'id': 'p1', 'name': 'Lamp', 'image': '', 'startDate': '2026-12-01', 'cost': 0, 'postDate': '', 'postPrice': 5,
             'saleDate': '', 'salePrice': 0, 'note': '', 'sold': False}]
MONTHS = {
    '2025-11': {'Dropin': 10, 'Boarding': 0, 'Walking': 0, 'Selling': 5, 'PetSitterAll': 10, 'ProductProfit': 5, 'PetProfit': 10, 'PetBooked': 0, 'SoldCount': 1},
    '2026-03': {'Dropin': 0, 'Boarding': 100, 'Walking': 0, 'Selling': 30, 'PetSitterAll': 100, 'ProductProfit': 20, 'PetProfit': 100, 'PetBooked': 0, 'SoldCount': 2},
    '2026-12': {'Dropin': 60, 'Boarding': 0, 'Walking': 0, 'Selling': 0, 'PetSitterAll': 60, 'ProductProfit': 0, 'PetProfit': 60, 'PetBooked': 40, 'SoldCount': 0},
    '2099-01': {'Dropin': 0, 'Boarding': 0, 'Walking': 20, 'Selling': 0, 'PetSitterAll': 20, 'ProductProfit': 0, 'PetProfit': 20, 'PetBooked': 20, 'SoldCount': 0},
}
SUMMARY = {'asOf': '2026-12-23', 'totalPetProfit': 190, 'totalPetEarned': 130, 'totalPetBooked': 60, 'totalProductProfit': 25,
           'netProfit': 215, 'totalCost': 0, 'soldCount': 3, 'monthlyData': MONTHS}
# what an older Code.gs sends: no PetBooked / SoldCount / totals split
OLD_SUMMARY = {'totalPetProfit': 120, 'totalProductProfit': 20, 'netProfit': 140, 'totalCost': 0, 'soldCount': 2, 'monthlyData': {
    '2026-03': {'Dropin': 0, 'Boarding': 100, 'Walking': 0, 'Selling': 30, 'PetSitterAll': 100, 'ProductProfit': 20, 'PetProfit': 100},
    '2099-01': {'Dropin': 0, 'Boarding': 0, 'Walking': 20, 'Selling': 0, 'PetSitterAll': 20, 'ProductProfit': 0, 'PetProfit': 20}}}
POKER = {'results': [
    {'date': '2026-12-01', 'sessionId': '9', 'player': 'P9', 'buyin': 1000, 'chipsCashedOut': 1000, 'lossGainChips': 0, 'payoutCAD': 0},
    {'date': '2026-12-01', 'sessionId': '10', 'player': 'P10', 'buyin': 1000, 'chipsCashedOut': 1000, 'lossGainChips': 0, 'payoutCAD': 0}],
    'rake': []}

FAKE_API = """
(function () {
  window.__calls = [];
  var f = window.__fake = __FAKE__;
  var realFetch = window.fetch;
  window.fetch = function (url, opts) {
    if (String(url).indexOf('https://script.google.com/') !== 0) return realFetch.apply(this, arguments);
    if (!navigator.onLine) return Promise.reject(new TypeError('Failed to fetch'));
    var req = JSON.parse(opts.body);
    window.__calls.push(req);
    if (f.errors && f.errors[req.action]) {
      return Promise.resolve(new Response(JSON.stringify({ ok: false, error: f.errors[req.action] }), { status: 200 }));
    }
    var a0 = req.args && req.args[0], data = null;
    switch (req.action) {
      case 'getPetSitterData': data = f.pets; break;
      case 'getPetJobs': data = f.jobs[a0] || []; break;
      case 'getPetExtraPhotos': data = f.photos[a0] || []; break;
      case 'getProducts': data = f.products; break;
      case 'getRevenueSummary': data = f.summary; break;
      case 'getPokerData': data = f.poker; break;
      case 'saveJob': data = { ok: true, jobs: f.jobs[a0.petId] || [], pets: f.pets, roomData: f.rooms }; break;
      case 'getRooms': data = f.rooms; break;
      case 'saveRoom':
        if (a0.isNew) f.rooms.rooms.push({ name: a0.name, open: a0.open !== false, note: '' });
        else f.rooms.rooms.forEach(function (r) { if (r.name === a0.name && a0.open !== undefined) r.open = a0.open; });
        data = { ok: true, roomData: f.rooms }; break;
      case 'deleteRoom':
        f.rooms.rooms = f.rooms.rooms.filter(function (r) { return r.name !== a0; });
        data = { ok: true, roomData: f.rooms }; break;
      case 'saveRoomClosure':
        var c = Object.assign({}, a0, { closureId: a0.closureId || 'cl-new' });
        f.rooms.closures = f.rooms.closures.filter(function (x) { return x.closureId !== c.closureId; }).concat([c]);
        data = { ok: true, roomData: f.rooms }; break;
      case 'deleteRoomClosure':
        f.rooms.closures = f.rooms.closures.filter(function (x) { return x.closureId !== a0; });
        data = { ok: true, roomData: f.rooms }; break;
      case 'updateAnimal': case 'addAnimal': data = { ok: true, pets: f.pets }; break;
      case 'deleteJob':
        f.jobs[req.args[1]] = (f.jobs[req.args[1]] || []).filter(function (j) { return j.jobId !== a0; });
        data = { ok: true, jobs: f.jobs[req.args[1]], pets: f.pets }; break;
      case 'deleteExtraPhoto':
        f.photos[a0] = (f.photos[a0] || []).filter(function (u) { return u !== req.args[1]; });
        data = { ok: true, photos: f.photos[a0] }; break;
      default: data = { ok: true };
    }
    var delay = f.delays[req.action + ':' + (typeof a0 === 'string' ? a0 : '')] || 0;
    return new Promise(function (res) {
      setTimeout(function () { res(new Response(JSON.stringify({ ok: true, data: data }), { status: 200 })); }, delay);
    });
  };
  try { localStorage.setItem('vanbiz_api_key', 'k'); } catch (e) {}
})();
"""


def fake(delays=None, summary=None, pets=None, errors=None):
    return {'errors': errors or {}, 'pets': pets or PETS, 'jobs': JOBS, 'photos': {'pa': ['https://lh3.googleusercontent.com/d/PHOTOA0000000000000000001']},
            'products': PRODUCTS, 'poker': POKER, 'summary': summary or SUMMARY, 'rooms': ROOMS, 'delays': delays or {}}


def open_page(browser, delays=None, dialog='accept', summary=None, pets=None, image_cors=True, server_errors=None):
    context = browser.new_context()
    page = context.new_page()
    errors, dialogs, requests = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def on_dialog(d):
        dialogs.append(d.message)
        d.accept() if dialog == 'accept' else d.dismiss()
    page.on('dialog', on_dialog)
    context.on('request', lambda r: requests.append(r.url))
    # third-party hosts the app may still reference; nothing here is the app's own code
    context.route('https://cdn.tailwindcss.com/**', lambda r, *_: r.fulfill(body='', content_type='text/javascript'))
    context.route('https://cdn.jsdelivr.net/**', lambda r, *_: r.fulfill(
        body='window.Chart=function(){this.destroy=function(){}};', content_type='text/javascript'))
    context.route('https://fonts.googleapis.com/**', lambda r, *_: r.fulfill(body='', content_type='text/css'))
    context.route('https://fonts.gstatic.com/**', lambda r, *_: r.abort())
    context.route('https://lh3.googleusercontent.com/**', lambda r, *_: r.fulfill(
        body=PNG_1PX, content_type='image/png', headers={'Access-Control-Allow-Origin': '*' if image_cors else 'https://another-site.example'}))
    context.route('https://drive.google.com/**', lambda r, *_: r.abort())
    page.add_init_script(FAKE_API.replace('__FAKE__', json.dumps(fake(delays, summary, pets, server_errors))))
    page.goto(BASE)
    page.wait_for_selector('#petList >> text=Mochi')
    page.errors, page.dialogs, page.requests = errors, dialogs, requests
    PAGES.append(page)
    return page


def card(page, name):
    return page.locator('#petList > div', has_text=name).first


def last_call(page, action):
    calls = [c for c in page.evaluate('window.__calls') if c['action'] == action]
    assert calls, 'no %s call' % action
    return calls[-1]['args']


TESTS = []
PAGES = []


def test(fn):
    TESTS.append(fn)
    return fn


@test
def a_slow_answer_for_the_previous_pet_does_not_show_in_the_next_pets_jobs_window(browser):
    page = open_page(browser, {'getPetJobs:pa': 1200, 'getPetExtraPhotos:pa': 1200})
    card(page, 'Mochi').locator('text=ดู Jobs').click()
    page.click('#jobsModal button:has-text("×")')
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_timeout(1600)
    jobs = page.inner_text('#jobsList')
    assert 'JOB-OF-B' in jobs and 'JOB-OF-A' not in jobs, jobs
    assert 'ยังไม่มีรูป' in page.inner_text('#photoGallery'), page.inner_text('#photoGallery')


@test
def the_buzzer_note_shows_on_the_card_next_to_the_care_summary(browser):
    page = open_page(browser)
    text = card(page, 'Mochi').inner_text()
    assert 'Buzz 1111 lockbox 0000' in text and 'Morning' in text, text


@test
def the_buzzer_note_is_shown_once_when_the_server_also_sends_it_as_note(browser):
    page = open_page(browser)
    text = card(page, 'Tofu').inner_text()
    assert text.count('Gate code 4321') == 1, text


@test
def the_address_shows_when_only_the_room_field_has_it(browser):
    page = open_page(browser)
    assert '12 Test Ave' in card(page, 'Tofu').inner_text()


@test
def search_finds_pets_by_room_address_and_buzzer_note(browser):
    page = open_page(browser)
    page.fill('#petSearchBox', '12 Test Ave')
    assert '1 / 3' in page.inner_text('#petCount') and 'Tofu' in page.inner_text('#petList')
    page.fill('#petSearchBox', 'lockbox')
    assert '1 / 3' in page.inner_text('#petCount') and 'Mochi' in page.inner_text('#petList')


@test
def the_buzzer_note_can_be_edited_and_is_sent_when_saving(browser):
    page = open_page(browser)
    card(page, 'Mochi').locator('text=แก้ไข').click()
    assert page.input_value('#an_note') == 'Buzz 1111 lockbox 0000'
    page.fill('#an_note', 'Bz 5555')
    page.click('#an_submitBtn')
    page.wait_for_timeout(300)
    assert last_call(page, 'updateAnimal')[0]['note'] == 'Bz 5555'


@test
def a_pet_loaded_without_a_known_note_does_not_send_one(browser):
    page = open_page(browser)
    card(page, 'Kumo').locator('text=แก้ไข').click()
    page.click('#an_submitBtn')
    page.wait_for_timeout(300)
    assert 'note' not in last_call(page, 'updateAnimal')[0]


@test
def the_care_log_address_has_its_own_field_and_does_not_fill_the_room(browser):
    page = open_page(browser)
    card(page, 'Kumo').locator('text=แก้ไข').click()
    assert page.input_value('#an_room') == ''
    assert page.input_value('#cl_addressUnit') == 'C care address'
    page.fill('#cl_addressUnit', 'New care address')
    page.click('#an_submitBtn')
    page.wait_for_timeout(300)
    payload = last_call(page, 'updateAnimal')[0]
    assert payload['room'] == '' and payload['careDetail']['addressUnit'] == 'New care address', payload


@test
def job_sessions_default_to_days_and_keep_a_manual_value(browser):
    page = open_page(browser)
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_selector('#jobsList >> text=JOB-OF-B')
    page.fill('#j_startDate', '2026-12-22')
    page.fill('#j_endDate', '2027-01-03')
    assert page.input_value('#j_sessions') == '13'
    page.fill('#j_sessions', '20')
    page.fill('#j_endDate', '2027-01-05')
    assert page.input_value('#j_sessions') == '20'
    page.fill('#j_price', '600')
    page.click('#j_submitBtn')
    page.wait_for_timeout(300)
    assert float(last_call(page, 'saveJob')[0]['sessions']) == 20


@test
def editing_a_job_shows_its_stored_sessions(browser):
    page = open_page(browser)
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_selector('#jobsList >> text=JOB-OF-B')
    page.click('#jobsList button:has-text("แก้ไข")')
    assert page.input_value('#j_sessions') == '3'


@test
def poker_history_sorts_session_10_before_session_9(browser):
    page = open_page(browser)
    page.click('#tab-poker')
    page.wait_for_selector('#pkRawTbody >> text=P10')
    first = page.locator('#pkRawTbody tr').first.inner_text()
    assert 'P10' in first, first


@test
def a_product_without_a_picture_shows_a_box_not_a_paw(browser):
    page = open_page(browser)
    page.click('#tab-inventory')
    page.wait_for_selector('#productList >> text=Lamp')
    text = page.inner_text('#productList')
    assert '📦' in text and '🐾' not in text, text


@test
def regression_all_tabs_open_without_script_errors(browser):
    page = open_page(browser)
    for tab in ('inventory', 'dashboard', 'poker', 'pets'):
        page.click('#tab-' + tab)
        page.wait_for_timeout(200)
    assert 'Mochi' in page.inner_text('#petList')


@test
def regression_unticking_sold_on_a_product_sends_sold_false(browser):
    page = open_page(browser)
    page.evaluate("window.__fake.products = [Object.assign({}, window.__fake.products[0], {sold: true, saleDate: '2026-12-02', salePrice: 5})]")
    page.click('#tab-inventory')
    page.wait_for_selector('#productList >> text=Lamp')
    page.click('#productList button:has-text("แก้ไข")')
    assert page.is_checked('#a_sold')
    page.uncheck('#a_sold')
    page.click('#a_submitBtn')
    page.wait_for_timeout(300)
    payload = last_call(page, 'updateProduct')[0]
    assert payload['sold'] is False and payload['saleDate'] == '', payload


@test
def regression_poker_form_calculates_money_and_fills_rake_from_missing_chips(browser):
    page = open_page(browser)
    page.click('#tab-poker')
    page.click('text=บันทึกผล Poker หลายคน')
    rows = page.query_selector_all('#pkBatchTbody tr')
    for tr, (bi, co) in zip(rows, [(1000, 1320), (1000, 700), (1500, 0), (1000, 2280)]):
        tr.query_selector('.pk-buyin').fill(str(bi))
        tr.query_selector('.pk-cashed').fill(str(co))
    assert rows[0].query_selector('.pk-cad').inner_text() == '$3.20'
    page.click('#pk_rakeFillBtn')
    assert page.input_value('#pk_rake') == '200'
    assert 'ลงตัว' in page.inner_text('#pk_balanceMsg')


@test
def regression_a_placement_photo_is_sent_with_the_pet(browser):
    page = open_page(browser)
    card(page, 'Mochi').locator('text=แก้ไข').click()
    page.set_input_files('#carePhotoTiles div:nth-child(1) input[type=file]', {
        'name': 'food.png', 'mimeType': 'image/png',
        'buffer': bytes.fromhex('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f30000000049454e44ae426082')})
    page.click('#an_submitBtn')
    page.wait_for_timeout(500)
    assert 'food' in last_call(page, 'updateAnimal')[0]['carePhotos']



# ---------- #3 delete ----------
@test
def a_job_can_be_deleted_from_the_jobs_window(browser):
    page = open_page(browser)
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_selector('#jobsList >> text=JOB-OF-B')
    page.click('#jobsList button[title="ลบ Job"]')
    page.wait_for_timeout(300)
    assert last_call(page, 'deleteJob') == ['jb1', 'pb']
    assert 'JOB-OF-B' not in page.inner_text('#jobsList')


@test
def cancelling_the_delete_keeps_the_job(browser):
    page = open_page(browser, dialog='dismiss')
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_selector('#jobsList >> text=JOB-OF-B')
    page.click('#jobsList button[title="ลบ Job"]')
    page.wait_for_timeout(300)
    assert not [c for c in page.evaluate('window.__calls') if c['action'] == 'deleteJob']
    assert 'JOB-OF-B' in page.inner_text('#jobsList')


@test
def deleting_the_job_being_edited_clears_the_edit_form(browser):
    page = open_page(browser)
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_selector('#jobsList >> text=JOB-OF-B')
    page.click('#jobsList button:has-text("แก้ไข")')
    assert page.input_value('#j_jobId') == 'jb1'
    page.click('#jobsList button[title="ลบ Job"]')
    page.wait_for_timeout(300)
    assert page.input_value('#j_jobId') == ''
    assert 'เพิ่ม Job' in page.inner_text('#jobFormTitle')


@test
def an_extra_photo_can_be_deleted_from_the_photo_viewer(browser):
    page = open_page(browser)
    card(page, 'Mochi').locator('text=ดู Jobs').click()
    page.wait_for_selector('#photoGallery a')
    page.click('#photoGallery a')
    page.click('#lightboxDelete')
    page.wait_for_timeout(300)
    assert last_call(page, 'deleteExtraPhoto') == ['pa', 'https://lh3.googleusercontent.com/d/PHOTOA0000000000000000001']
    assert page.is_hidden('#lightbox')
    assert 'ยังไม่มีรูป' in page.inner_text('#photoGallery')


@test
def placement_photos_open_without_a_delete_button(browser):
    page = open_page(browser)
    page.evaluate("""() => { var p = petsData.find(x => x.id === 'pa'); p.careDetail.photos = { food: 'https://lh3.googleusercontent.com/d/FOODPHOTO00000000000000001' }; renderPets(); }""")
    card(page, 'Mochi').locator('button:has-text("อาหาร")').click()
    assert page.is_visible('#lightbox')
    assert page.locator('#lightboxDelete').count() == 1, 'the viewer has no delete button at all'
    assert page.is_hidden('#lightboxDelete')


# ---------- #4 profit overview ----------
def open_dashboard(browser, summary=None):
    page = open_page(browser, summary=summary)
    page.click('#tab-dashboard')
    page.wait_for_selector('#dashYear option[value="2026"]', state='attached')
    return page


@test
def the_dashboard_lists_years_with_data_and_starts_on_this_year(browser):
    page = open_dashboard(browser)
    values = page.eval_on_selector_all('#dashYear option', 'els => els.map(e => e.value)')
    assert values == ['all', '2099', '2026', '2025'], values
    expected = str(THIS_YEAR) if str(THIS_YEAR) in values else 'all'
    assert page.input_value('#dashYear') == expected


@test
def a_year_shows_earned_and_booked_ahead_separately(browser):
    page = open_dashboard(browser)
    page.select_option('#dashYear', '2026')
    assert page.inner_text('#kpiEarned') == '$140.00 CAD'
    assert page.inner_text('#kpiBooked') == '$40.00 CAD'
    assert page.inner_text('#kpiPetProfit') == '$120.00 CAD'
    assert page.inner_text('#kpiProductProfit') == '$20.00 CAD'
    assert '2 รายการ' in page.inner_text('#kpiSoldCount')


@test
def all_years_adds_up_every_year(browser):
    page = open_dashboard(browser)
    page.select_option('#dashYear', 'all')
    assert page.inner_text('#kpiEarned') == '$155.00 CAD'
    assert page.inner_text('#kpiBooked') == '$60.00 CAD'
    assert '3 รายการ' in page.inner_text('#kpiSoldCount')


@test
def with_an_older_server_future_months_count_as_booked(browser):
    page = open_dashboard(browser, summary=OLD_SUMMARY)
    page.select_option('#dashYear', 'all')
    assert page.inner_text('#kpiEarned') == '$120.00 CAD'
    assert page.inner_text('#kpiBooked') == '$20.00 CAD'


# ---------- #5 speed and offline ----------
@test
def styles_come_from_the_apps_own_css_not_the_tailwind_compiler(browser):
    page = open_page(browser)
    assert not [u for u in page.requests if 'cdn.tailwindcss.com' in u]
    bg = page.evaluate("getComputedStyle(document.querySelector('header')).backgroundColor")
    assert bg == 'rgb(79, 70, 229)', bg


@test
def charts_load_from_the_app_not_a_cdn(browser):
    page = open_page(browser)
    page.click('#tab-dashboard')
    page.wait_for_timeout(300)
    assert not [u for u in page.requests if 'cdn.jsdelivr.net' in u]
    assert page.evaluate('typeof Chart') == 'function'


def wait_until(page, js, timeout=15):
    """Poll an (async) JS condition. page.wait_for_function does not await promises, so it can't be used for caches."""
    end = time.time() + timeout
    while time.time() < end:
        if page.evaluate(js):
            return
        page.wait_for_timeout(200)
    raise AssertionError('timed out waiting for: ' + ' '.join(js.split())[:90])


def go_offline_after_first_visit(page):
    wait_until(page, """async () => {
        for (const k of await caches.keys()) {
            const urls = (await (await caches.open(k)).keys()).map(r => r.url);
            if (urls.some(u => u.endsWith('/VanBiz/')) && urls.some(u => u.includes('tailwind.css'))) return true;
        }
        return false;
    }""")
    page.context.set_offline(True)
    SERVER['down'] = True


@test
def the_app_opens_offline_after_one_visit_and_shows_saved_data(browser):
    page = open_page(browser)
    go_offline_after_first_visit(page)
    page.reload()
    page.wait_for_selector('#petList >> text=Mochi', timeout=10000)
    assert page.is_visible('#offlineBanner')
    bg = page.evaluate("getComputedStyle(document.querySelector('header')).backgroundColor")
    assert bg == 'rgb(79, 70, 229)', bg


@test
def opening_another_file_of_the_site_does_not_replace_the_saved_app(browser):
    page = open_page(browser)
    go_offline_after_first_visit(page)
    page.context.set_offline(False)
    SERVER['down'] = False
    page.goto(BASE + 'manifest.json')
    go_offline_after_first_visit(page)
    page.goto(BASE)
    page.wait_for_selector('#petList >> text=Mochi', timeout=10000)


@test
def offline_updates_show_a_banner_instead_of_error_popups(browser):
    page = open_page(browser)
    go_offline_after_first_visit(page)
    page.click('#tab-inventory')
    page.click('#tab-pets')
    page.click('text=รีเฟรช')
    page.wait_for_timeout(500)
    assert page.is_visible('#offlineBanner')
    assert not page.dialogs, page.dialogs


@test
def placement_photos_seen_once_still_show_offline(browser):
    photo = 'https://lh3.googleusercontent.com/d/FOODPHOTO00000000000000001'
    pets = json.loads(json.dumps(PETS))
    pets[0]['careDetail']['photos'] = {'food': photo}
    page = open_page(browser, pets=pets)
    page.wait_for_function('!!navigator.serviceWorker.controller', timeout=15000)
    page.evaluate('renderPets()')   # shown again now that the service worker is in charge of image requests
    wait_until(page, """async () => (await (await caches.open('vanbiz-images-v1')).keys()).some(r => r.url.includes('FOODPHOTO'))""")
    go_offline_after_first_visit(page)
    page.reload()
    page.wait_for_selector('#petList >> text=Mochi', timeout=10000)
    img = card(page, 'Mochi').locator('img[src*="FOODPHOTO"]')
    page.wait_for_function("(el) => el.complete", arg=img.element_handle(), timeout=10000)
    assert img.evaluate('el => el.naturalWidth') > 0


@test
def photos_still_show_if_google_does_not_allow_cors(browser):
    page = open_page(browser, image_cors=False)
    page.wait_for_function('!!navigator.serviceWorker.controller', timeout=15000)
    # a photo this page hasn't loaded yet, so the request goes through the service worker
    page.evaluate("""() => { var p = petsData.find(x => x.id === 'pa'); p.careDetail = Object.assign({}, p.careDetail, { photos: { food: 'https://lh3.googleusercontent.com/d/NOCORSPHOTO000000000000001' } }); renderPets(); }""")
    img = card(page, 'Mochi').locator('img[src*="NOCORSPHOTO"]')
    page.wait_for_function("(el) => el.complete", arg=img.element_handle(), timeout=10000)
    assert img.evaluate('el => el.naturalWidth') > 0


@test
def jobs_seen_once_still_show_offline(browser):
    page = open_page(browser)
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_selector('#jobsList >> text=JOB-OF-B')
    page.click('#jobsModal button:has-text("×")')
    go_offline_after_first_visit(page)
    card(page, 'Tofu').locator('text=ดู Jobs').click()
    page.wait_for_timeout(500)
    assert 'JOB-OF-B' in page.inner_text('#jobsList'), page.inner_text('#jobsList')

# ---------- room booking (BR1 / BR2 / LV) ----------
def open_rooms(browser):
    page = open_page(browser)
    page.click('#pview-rooms')
    page.wait_for_selector('#roomGrid [data-room="BR1"]')
    return page


def open_jobs(page, name):
    card(page, name).locator('text=ดู Jobs').click()
    page.wait_for_selector('#j_room option[value="BR1"]', state='attached')


@test
def the_room_page_shows_each_room_and_who_is_in_it(browser):
    page = open_rooms(browser)
    assert page.is_hidden('#petList')
    assert 'Kumo' in page.inner_text('#roomGrid [data-room="BR1"] [data-job="jk1"]')
    assert page.locator('#roomGrid [data-room="BR2"] [data-closure="cl1"]').count() == 1
    assert 'ปิด' in page.inner_text('#roomGrid [data-room="LV"] .room-name')


@test
def a_current_stay_without_a_room_gets_its_own_row(browser):
    page = open_rooms(browser)
    row = page.locator('#roomGrid [data-room=""]')
    assert row.locator('[data-job="ja2"]').count() == 1
    assert row.locator('[data-job="ja1"]').count() == 0, 'a past stay without a room should not be listed'


@test
def tapping_a_stay_opens_that_job_for_editing(browser):
    page = open_rooms(browser)
    page.click('#roomGrid [data-job="jk1"]')
    page.wait_for_function("document.getElementById('j_jobId').value === 'jk1'")
    assert page.is_visible('#jobsModal')
    assert page.input_value('#j_room') == 'BR1'
    assert page.input_value('#j_checkIn') == '14:00'
    assert page.input_value('#j_checkOut') == '11:00'


@test
def room_and_times_show_only_for_boarding(browser):
    page = open_page(browser)
    open_jobs(page, 'Tofu')
    page.select_option('#j_type', 'Dropin Visit')
    assert page.is_hidden('#j_roomFields')
    page.select_option('#j_type', 'Boarding')
    assert page.is_visible('#j_roomFields')


@test
def a_closed_room_cannot_be_picked_for_a_stay(browser):
    page = open_page(browser)
    open_jobs(page, 'Tofu')
    assert page.eval_on_selector('#j_room option[value="LV"]', 'o => o.disabled')


@test
def saving_a_boarding_job_sends_its_room_and_times(browser):
    page = open_page(browser)
    open_jobs(page, 'Tofu')
    page.select_option('#j_type', 'Boarding')
    page.select_option('#j_room', 'BR2')
    page.fill('#j_startDate', day(10))
    page.fill('#j_endDate', day(12))
    page.fill('#j_checkIn', '15:00')
    page.fill('#j_checkOut', '10:00')
    page.click('#j_submitBtn')
    page.wait_for_timeout(300)
    sent = last_call(page, 'saveJob')[0]
    assert [sent['room'], sent['checkInTime'], sent['checkOutTime']] == ['BR2', '15:00', '10:00'], sent


@test
def the_form_warns_when_another_household_has_the_room(browser):
    page = open_page(browser)
    open_jobs(page, 'Tofu')
    page.select_option('#j_type', 'Boarding')
    page.fill('#j_startDate', day(1))
    page.fill('#j_endDate', day(2))   # overlaps Kumo in BR1; BR2 is closed only from day+3
    page.select_option('#j_room', 'BR1')
    hint = page.inner_text('#j_roomHint')
    assert 'ไม่ว่าง' in hint and 'Kumo' in hint, hint
    page.select_option('#j_room', 'BR2')
    assert 'ว่าง' in page.inner_text('#j_roomHint') and 'ไม่ว่าง' not in page.inner_text('#j_roomHint')


@test
def the_job_list_shows_room_and_times(browser):
    page = open_page(browser)
    card(page, 'Kumo').locator('text=ดู Jobs').click()
    page.wait_for_selector('#jobsList >> text=ROOM-STAY')
    text = page.inner_text('#jobsList')
    assert 'BR1' in text and '14:00' in text and '11:00' in text, text


@test
def book_room_picks_a_pet_then_opens_its_boarding_form(browser):
    page = open_rooms(browser)
    page.click('#bookRoomBtn')
    page.fill('#bookRoomSearch', 'tof')
    page.click('#bookRoomList button:has-text("Tofu")')
    page.wait_for_function("document.getElementById('j_petId').value === 'pb'")
    assert page.input_value('#j_type') == 'Boarding'
    assert page.is_visible('#j_roomFields')


@test
def tapping_an_empty_day_books_that_room_on_that_day(browser):
    page = open_rooms(browser)
    page.click('#roomGrid [data-room="BR2"] [data-day="%s"]' % day(7))
    page.click('#bookRoomList button:has-text("Tofu")')
    page.wait_for_function("document.getElementById('j_petId').value === 'pb'")
    assert page.input_value('#j_room') == 'BR2'
    assert page.input_value('#j_startDate') == day(7)


@test
def rooms_can_be_added_switched_and_deleted(browser):
    page = open_rooms(browser)
    page.click('#manageRoomsBtn')
    page.fill('#newRoomName', 'BR3')
    page.click('#addRoomBtn')
    page.wait_for_timeout(300)
    assert last_call(page, 'saveRoom') == [{'name': 'BR3', 'isNew': True}]
    assert page.locator('#roomGrid [data-room="BR3"]').count() == 1
    page.click('#manageRoomList [data-room="LV"] [data-action="toggle"]')
    page.wait_for_timeout(300)
    assert last_call(page, 'saveRoom') == [{'name': 'LV', 'open': True}]
    page.click('#manageRoomList [data-room="BR2"] [data-action="delete"]')
    page.wait_for_timeout(300)
    assert last_call(page, 'deleteRoom') == ['BR2']
    assert page.locator('#roomGrid [data-room="BR2"]').count() == 0


@test
def a_room_can_be_closed_for_a_date_and_time_range(browser):
    page = open_rooms(browser)
    page.click('#manageRoomsBtn')
    page.select_option('#rc_room', 'BR1')
    page.fill('#rc_startDate', day(5))
    page.fill('#rc_startTime', '08:00')
    page.fill('#rc_endDate', day(6))
    page.fill('#rc_endTime', '20:00')
    page.fill('#rc_reason', 'GUESTS')
    page.click('#rc_saveBtn')
    page.wait_for_timeout(300)
    sent = last_call(page, 'saveRoomClosure')[0]
    assert [sent['room'], sent['startDate'], sent['startTime'], sent['endDate'], sent['endTime'], sent['reason']] == \
        ['BR1', day(5), '08:00', day(6), '20:00', 'GUESTS'], sent
    assert 'GUESTS' in page.inner_text('#closureList')
    assert page.locator('#roomGrid [data-room="BR1"] [data-closure="cl-new"]').count() == 1


@test
def the_room_page_says_apps_script_needs_updating_when_it_does_not_know_rooms_yet(browser):
    page = open_page(browser, server_errors={'getRooms': 'ไม่รู้จักคำสั่ง: getRooms'})
    page.click('#pview-rooms')
    page.wait_for_selector('#roomGrid >> text=Code.gs')
    assert 'Deploy' in page.inner_text('#roomGrid')


@test
def a_closure_can_be_removed(browser):
    page = open_rooms(browser)
    page.click('#manageRoomsBtn')
    page.click('#closureList [data-closure="cl1"] [data-action="delete"]')
    page.wait_for_timeout(300)
    assert last_call(page, 'deleteRoomClosure') == ['cl1']
    assert page.locator('#roomGrid [data-closure="cl1"]').count() == 0


def main():
    global BASE
    failed = 0
    BASE = serve_repo()
    only = sys.argv[1:]
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME if os.path.exists(CHROME) else None, args=['--no-sandbox'])
        for fn in TESTS:
            if only and not any(o in fn.__name__ for o in only):
                continue
            try:
                del PAGES[:]
                fn(browser)
                errors = [e for pg in PAGES for e in pg.errors]
                assert not errors, 'page error: ' + errors[0]
                print('PASS  ' + fn.__name__)
            except Exception as e:  # noqa: BLE001
                failed += 1
                msg = str(e).strip().splitlines()[0] if str(e).strip() else type(e).__name__
                print('FAIL  %s\n      %s' % (fn.__name__, msg[:300]))
            finally:
                SERVER['down'] = False
                for pg in PAGES:
                    pg.context.close()
        browser.close()
    ran = len([t for t in TESTS if not only or any(o in t.__name__ for o in only)])
    print('\n%d/%d passed' % (ran - failed, ran))
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
