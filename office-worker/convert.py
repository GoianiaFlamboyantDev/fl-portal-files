"""One UNO task. Password is received over stdin and never stored in a file."""
from html import escape
from html.parser import HTMLParser
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import olefile
import uno
import unohelper
from com.sun.star.task import XInteractionHandler


class AbortInteraction(unohelper.Base, XInteractionHandler):
    def handle(self, request):
        for continuation in request.getContinuations():
            if hasattr(continuation, 'select') and continuation.queryInterface(uno.getTypeByName('com.sun.star.task.XInteractionAbort')):
                continuation.select()
                return


def props(**values):
    result = []
    for name, value in values.items():
        prop = uno.createUnoStruct('com.sun.star.beans.PropertyValue')
        prop.Name, prop.Value = name, value
        result.append(prop)
    return tuple(result)


def encrypted(path, ext):
    with olefile.OleFileIO(str(path)) as ole:
        if ext == 'doc':
            fib = ole.openstream('WordDocument').read(12)
            return len(fib) == 12 and bool(fib[11] & 1)
        if ext == 'ppt':
            header = ole.openstream('Current User').read(16)
            return len(header) == 16 and int.from_bytes(header[12:16], 'little') == 0xF3D1C4DF
        stream = ole.openstream('Workbook' if ole.exists('Workbook') else 'Book')
        while True:
            header = stream.read(4)
            if len(header) != 4:
                return False
            record, size = int.from_bytes(header[:2], 'little'), int.from_bytes(header[2:], 'little')
            if record == 0x002F:
                return True
            stream.read(size)


def safe_source(path):
    with olefile.OleFileIO(str(path)) as ole:
        for entry in ole.listdir():
            name = '/'.join(entry).lower()
            if any(marker in name for marker in ['vba', 'macros', 'digitalsignature', '_xmlsignatures', 'objectpool', 'mbd']):
                raise RuntimeError('office_unsupported_embedded_content')


class SafeHtml(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in {'script', 'iframe', 'frame', 'object', 'embed', 'link', 'base'}:
            raise RuntimeError('office_unsupported_html_content')
        clean = []
        for name, value in attrs:
            if name in {'src', 'data', 'background', 'srcset'} and value:
                raise RuntimeError('office_unsupported_html_content')
            if tag == 'meta' and name == 'http-equiv' and value.lower() == 'refresh':
                raise RuntimeError('office_unsupported_html_content')
            if name.startswith('on'):
                continue
            if name == 'href' and re.match(r'\s*(javascript|vbscript|data):', value or '', re.I):
                continue
            clean.append(name if value is None else name + '="' + escape(value, quote=True) + '"')
        self.parts.append('<' + tag + (' ' + ' '.join(clean) if clean else '') + '>')

    def handle_endtag(self, tag):
        self.parts.append('</' + tag + '>')

    def handle_data(self, data):
        self.parts.append(data)

    def handle_entityref(self, name):
        self.parts.append('&' + name + ';')

    def handle_charref(self, name):
        self.parts.append('&#' + name + ';')


def safe_html(path, scratch):
    data = path.read_bytes()
    encoding = 'utf-16' if data.startswith((b'\xff\xfe', b'\xfe\xff')) else 'utf-8-sig'
    text = data.decode(encoding)
    if not re.match(r'(?:(?:<!--.*?-->|<!doctype\s+html[^>]*>)\s*)*<html(?:\s|>)', text.lstrip(), re.I | re.S):
        raise RuntimeError('office_invalid_html')
    if re.search(r'url\s*\(|@import', text, re.I):
        raise RuntimeError('office_unsupported_html_content')
    parser = SafeHtml()
    parser.feed(text)
    parser.close()
    normalized = scratch / 'source.html'
    normalized.write_text(''.join(parser.parts), encoding=encoding)
    return normalized


def load(desktop, path, password='', html=False):
    options = props(Hidden=True, ReadOnly=False, UpdateDocMode=0, MacroExecutionMode=0,
                    Password=password, InteractionHandler=AbortInteraction())
    if html:
        options += props(FilterName='HTML (StarCalc)', FilterOptions='0;0', DocumentService='com.sun.star.sheet.SpreadsheetDocument')
    return desktop.loadComponentFromURL(uno.systemPathToFileUrl(str(path)), '_blank', 0, options)


def pdf(document, output, ext):
    document.storeToURL(uno.systemPathToFileUrl(str(output)), props(
        FilterName={'doc': 'writer_pdf_Export', 'xls': 'calc_pdf_Export', 'ppt': 'impress_pdf_Export'}[ext], Overwrite=True))


def fingerprints(pdf_path, scratch, visual=True, normalize_spacing=False):
    info = subprocess.check_output(['pdfinfo', str(pdf_path)], stderr=subprocess.DEVNULL).decode()
    pages = int(re.search(r'^Pages:\s+(\d+)', info, re.M).group(1))
    if pages > int(os.environ.get('OFFICE_MAX_VALIDATION_PAGES', '100')):
        raise RuntimeError('office_too_many_pages')
    hashes = []
    for page in range(1, pages + 1) if visual else ():
        prefix = scratch / 'page'
        subprocess.run(['pdftoppm', '-f', str(page), '-l', str(page), '-singlefile', '-r', '60', '-scale-to', '1600', str(pdf_path), str(prefix)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        image = prefix.with_suffix('.ppm')
        hashes.append(hashlib.sha256(image.read_bytes()).hexdigest())
        image.unlink()
    text = subprocess.check_output(['pdftotext', '-layout', str(pdf_path), '-'], stderr=subprocess.DEVNULL)
    if normalize_spacing:
        text = b' '.join(text.split())
    return {'pages': pages, 'pixels': hashes, 'text': hashlib.sha256(text).hexdigest()}


def cells(document):
    result = []
    count = 0
    for sheet in document.Sheets:
        cursor = sheet.createCursor()
        cursor.gotoEndOfUsedArea(False)
        address = cursor.getRangeAddress()
        count += (address.EndColumn + 1) * (address.EndRow + 1)
        if count > 100000:
            raise RuntimeError('office_too_many_cells')
        result.append((sheet.Name, sheet.IsVisible, sheet.getCellRangeByPosition(0, 0, address.EndColumn, address.EndRow).getFormulaArray()))
    return result


def main(payload):
    folder = Path('/exchange') / payload['id']
    source, output = folder / 'input', folder / 'output'
    protected = payload.get('level', 3) >= 3
    html = payload.get('sourceFormat', 'ole') == 'html'
    if protected and len(payload['password'].encode('utf-16-le')) // 2 > 15:
        raise RuntimeError('office_password_too_long')
    scratch = folder / 'scratch'
    scratch.mkdir(mode=0o700)
    temporary = scratch / ('protected.' + payload['ext'])
    if html:
        source = safe_html(source, scratch)
    else:
        safe_source(source)
    if not html and encrypted(source, payload['ext']):
        raise RuntimeError('office_original_already_protected')
    context = uno.getComponentContext()
    resolver = context.ServiceManager.createInstanceWithContext('com.sun.star.bridge.UnoUrlResolver', context)
    remote = resolver.resolve('uno:socket,host=127.0.0.1,port=2002;urp;StarOffice.ComponentContext')
    desktop = remote.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', remote)
    document = load(desktop, source, html=html)
    if document is None:
        raise RuntimeError('office_open_failed')
    if html:
        imported_cells = cells(document) if payload['validate'] else None
        normalized = scratch / 'normalized.xls'
        try:
            document.storeAsURL(uno.systemPathToFileUrl(str(normalized)), props(
                FilterName='MS Excel 97', Overwrite=True))
        finally:
            document.close(True)
        document = load(desktop, normalized)
        if document is None:
            raise RuntimeError('office_open_failed')
        if imported_cells is not None and imported_cells != cells(document):
            document.close(True)
            raise RuntimeError('office_formula_preservation_failed')
    before_cells = None
    try:
        before_cells = cells(document) if payload['validate'] and payload['ext'] == 'xls' else None
        if payload['validate']:
            pdf(document, scratch / 'before.pdf', payload['ext'])
        document.storeAsURL(uno.systemPathToFileUrl(str(temporary)), props(
            FilterName={'doc': 'MS Word 97', 'xls': 'MS Excel 97', 'ppt': 'MS PowerPoint 97'}[payload['ext']],
            Password=payload['password'], Overwrite=True))
    finally:
        document.close(True)
    if encrypted(temporary, payload['ext']) != protected:
        raise RuntimeError('office_encryption_not_supported')
    document = load(desktop, temporary, payload['password'])
    if document is None:
        raise RuntimeError('office_password_verification_failed')
    try:
        if before_cells is not None and before_cells != cells(document):
            raise RuntimeError('office_formula_preservation_failed')
        if payload['validate']:
            pdf(document, scratch / 'after.pdf', payload['ext'])
    finally:
        document.close(True)
    if protected:
        wrong = load(desktop, temporary, 'wrong-' + payload['id'])
        if wrong is not None:
            wrong.close(True)
            raise RuntimeError('office_password_not_required')
    before = None
    if payload['validate']:
        visual = payload.get('validateVisual', True)
        normalize_spacing = payload['ext'] == 'xls' and not visual
        before = fingerprints(scratch / 'before.pdf', scratch, visual=visual, normalize_spacing=normalize_spacing)
        after = fingerprints(scratch / 'after.pdf', scratch, visual=visual, normalize_spacing=normalize_spacing)
        if before != after:
            return {'ok': False, 'code': 'office_preservation_failed', 'validation_detail': {'text_equal': before['text'] == after['text'], 'pages_before': before['pages'], 'pages_after': after['pages'], 'changed_pages': [i + 1 for i, pair in enumerate(zip(before['pixels'], after['pixels'])) if pair[0] != pair[1]]}}
    if temporary.stat().st_size > int(os.environ.get('OFFICE_MAX_OUTPUT_BYTES', '134217728')):
        raise RuntimeError('office_output_too_large')
    temporary.replace(output)
    return {'ok': True, 'size': output.stat().st_size, 'sha256': hashlib.sha256(output.read_bytes()).hexdigest(),
            'validation_pages': before['pages'] if before else None, 'validation': ('render_and_password' if payload.get('validateVisual', True) else 'text_pages_and_password') if before else 'password_only'}


if __name__ == '__main__':
    try:
        result = main(json.loads(sys.stdin.buffer.read(4097)))
    except Exception as error:
        code = str(error)
        result = {'ok': False, 'code': code if re.fullmatch('[a-z_]{1,80}', code) else 'office_conversion_failed'}
    print(json.dumps(result))
