"""Run inside office-worker with Python stdin to verify independent visual validation."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, '/opt/office-worker')
import convert


class ValidationTests(unittest.TestCase):
    def fingerprint(self, text=b'preserved text', pages=2):
        with patch.object(convert.subprocess, 'check_output', side_effect=[
            ('Pages: ' + str(pages) + '\n').encode(), text
        ]), patch.object(convert.subprocess, 'run') as render:
            result = convert.fingerprints(Path('test.pdf'), Path('/tmp'), visual=False)
            render.assert_not_called()
            return result

    def test_without_visual_checks_text_and_page_count(self):
        result = self.fingerprint()
        self.assertEqual(result['pages'], 2)
        self.assertEqual(result['text'], hashlib.sha256(b'preserved text').hexdigest())
        self.assertEqual(result['pixels'], [])

    def test_spreadsheet_pdf_layout_spaces_can_be_normalized(self):
        with patch.object(convert.subprocess, 'check_output', side_effect=[b'Pages: 1\n', b'A  B\n']):
            result = convert.fingerprints(Path('test.pdf'), Path('/tmp'), visual=False, normalize_spacing=True)
        self.assertEqual(result['text'], hashlib.sha256(b'A B').hexdigest())

    def test_text_changes_are_still_detected(self):
        self.assertNotEqual(self.fingerprint(), self.fingerprint(text=b'changed text'))

    def test_page_count_changes_are_still_detected(self):
        self.assertNotEqual(self.fingerprint(), self.fingerprint(pages=3))

    def test_visual_enabled_still_hashes_pixels(self):
        with tempfile.TemporaryDirectory() as directory:
            scratch = Path(directory)
            def render(*args, **kwargs):
                (scratch / 'page.ppm').write_bytes(b'raster data')
            with patch.object(convert.subprocess, 'check_output', side_effect=[b'Pages: 2\n', b'text']), patch.object(convert.subprocess, 'run', side_effect=render) as raster:
                result = convert.fingerprints(Path('test.pdf'), scratch)
            self.assertEqual(raster.call_count, 2)
            self.assertEqual(len(result['pixels']), 2)


class HtmlTests(unittest.TestCase):
    def sanitize(self, html, encoding='utf-8'):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source = folder / 'input'
            source.write_text(html, encoding=encoding)
            return convert.safe_html(source, folder).read_text(encoding='utf-16' if encoding == 'utf-16' else 'utf-8-sig')

    def test_plain_table_without_controls_or_events(self):
        html = '<html><body><table><tr><td>00123</td><td>Texto</td></tr></table></body></html>'
        self.assertIn('<td>00123</td>', self.sanitize(html))
        self.assertIn('<td>Texto</td>', self.sanitize(html, encoding='utf-16'))

    def test_interface_events_removed_and_content_type_allowed(self):
        html = '<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body><table onclick="event()"><tr><td onchange="event()">Texto</td></tr></table></body></html>'
        result = self.sanitize(html)
        self.assertNotIn('onclick', result)
        self.assertNotIn('onchange', result)
        self.assertIn('Texto', result)

    def test_external_resources_and_scripts_rejected(self):
        for content in ['<script>alert(1)</script>', '<img src="file:///etc/passwd">', '<style>@import "x";</style>']:
            with self.assertRaisesRegex(RuntimeError, 'office_unsupported_html_content'):
                self.sanitize('<html><body>' + content + '</body></html>')


if __name__ == '__main__':
    unittest.main()
