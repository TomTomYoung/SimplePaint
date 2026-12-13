"""Run with Playwright, Chromium and Python 3."""
import json
import os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

http = ThreadingHTTPServer(('127.0.0.1',0), partial(Quiet,directory=str(root)))
Thread(target=http.serve_forever,daemon=True).start()
url = 'http://127.0.0.1:'+str(http.server_port)+'/'
errors=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    for width,height in [(320,680),(375,780),(740,390),(820,870),(1280,800)]:
        page=b.new_page(viewport={'width':width,'height':height},has_touch=True,device_scale_factor=1,
                        color_scheme='dark' if width==375 else 'light')
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.set_default_timeout(4500)
        page.goto(url)
        page.wait_for_selector('#undo:disabled')
        page.wait_for_function("document.querySelector('#autosaveBadge').textContent.match(/\\d+:\\d+/)")
        click,fill=page.click,page.fill
        def panel(view):
            if width<=800:
                page.tap('#compactNav [data-view='+view+']')
                page.wait_for_timeout(80)
                if view!='canvas':
                    check='#layerPanel' if view=='layers' else '#leftPanel'
                    dims=page.locator(check).evaluate('e=>[e.clientWidth,e.scrollWidth]')
                    assert dims[1] <= dims[0]+1,(width,view,dims)
        def save(fmt):
            click('#saveImage')
            page.select_option('#saveFormat',fmt)
            with page.expect_download() as saved:
                click('#saveDialog button[value=save]')
            download=saved.value
            return {'name':download.suggested_filename, 'mimeType':'application/octet-stream',
                    'buffer':download.path().read_bytes()}
        def choose(file, decision=None):
            with page.expect_file_chooser() as fc:
                click('#open')
            fc.value.set_files(file)
            if decision:
                click('#replaceDialog button[value='+decision+']')
            page.wait_for_selector('#loadingDialog',state='hidden')
        def draw():
            rect=page.locator('#canvasArea').bounding_box()
            x,y=rect['x']+rect['width']/2,rect['y']+rect['height']/2
            page.mouse.move(x-15,y)
            page.mouse.down()
            page.mouse.move(x+15,y,steps=7)
            page.mouse.up()
            page.wait_for_selector('#undo:enabled')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        panel('settings')
        assert page.locator('#toolPropContainer').is_visible()
        panel('tools')
        click('[data-tool=brush]')
        panel('canvas')
        click('#newDoc')
        fill('#newDialog [name=width]','160')
        fill('#newDialog [name=height]','120')
        page.check('#newDialog [name=transparent]')
        click('#newDialog [value=create]')
        draw()
        png=save('png')
        assert int.from_bytes(png['buffer'][16:20],'big')==160
        assert int.from_bytes(png['buffer'][20:24],'big')==120
        panel('layers')
        click('#addLayerBtn')
        row=page.locator('.layer-item.active')
        row.locator('.layer-rename').click()
        name=row.locator('input[type=text]')
        name.fill('影')
        name.press('Enter')
        assert row.locator('.layer-name').inner_text()=='影'
        draw()
        row.locator('select').select_option('multiply')
        row.locator('input[type=range]').press('ArrowLeft')
        row.locator('.layer-meta-top input[type=checkbox]').uncheck()
        click('#undo')
        assert row.locator('.layer-meta-top input[type=checkbox]').is_checked()
        click('#redo')
        click('#addVectorLayerBtn')
        project=save('project')
        assert project['name'].endswith('.simplepaint')
        original=json.loads(project['buffer'])
        assert original['activeLayer']==2 and original['layers'][2]['type']=='vector'
        shadow=original['layers'][1]
        assert (shadow['mode'],shadow['opacity'],shadow['name'],shadow['visible'])==('multiply',.99,'影',False),shadow['name']
        click('#newDoc')
        click('#newDialog [value=cancel]')
        assert page.locator('.layer-item').count()==3
        choose(png,'cancel')
        assert page.locator('.layer-item').count()==3
        choose({**project,'buffer':b'{}'},'open')
        page.wait_for_selector('#status:text("ファイルを開けませんでした")')
        assert json.loads(save('project')['buffer'])==original
        choose(png,'open')
        page.wait_for_selector('#layerList .layer-item:only-child')
        choose(project,'open')
        page.wait_for_selector('#layerList .layer-item:nth-child(3)')
        assert json.loads(save('project')['buffer'])==original
        assert save('png')['buffer']==png['buffer']
        if width==375:
            page.wait_for_timeout(1200)
            page.reload()
            click('#recoveryDialog [value=restore]')
            panel('layers')
            page.wait_for_selector('#layerList .layer-item:nth-child(3)')
            assert json.loads(save('project')['buffer'])==original
        print(width,'draw, undo, PNG, layered save, cancel, invalid file, reopen OK',flush=True)
        page.close()
    b.close()
http.shutdown()
assert not errors,errors
