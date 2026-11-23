#!/usr/bin/env python3
"""Tests for the SVG asset pipeline. No network: the model is stubbed."""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))
import importlib.util

spec = importlib.util.spec_from_file_location(
    "svg_asset",
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts", "svg-asset.py"),
)
svg_asset = importlib.util.module_from_spec(spec)
spec.loader.exec_module(svg_asset)


GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.5"/></svg>'


class TestExtraction(unittest.TestCase):
    def test_plain_svg_passes(self):
        self.assertEqual(svg_asset.extract_svg(GOOD), GOOD)

    def test_markdown_fence_stripped(self):
        wrapped = f"```svg\n{GOOD}\n```"
        self.assertEqual(svg_asset.extract_svg(wrapped), GOOD)

    def test_prose_around_svg_stripped(self):
        noisy = f"Sure! Here is your icon:\n\n{GOOD}\n\nLet me know if you need changes."
        self.assertEqual(svg_asset.extract_svg(noisy), GOOD)

    def test_missing_svg_exits(self):
        with self.assertRaises(SystemExit):
            svg_asset.extract_svg("I cannot draw that.")

    def test_unclosed_svg_exits(self):
        """A truncated document must never be written to disk."""
        with self.assertRaises(SystemExit):
            svg_asset.extract_svg('<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"/>')

    def test_embedded_raster_rejected(self):
        """A PNG in a data URI is not a vector asset; it would not scale."""
        raster = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'
            '<image href="data:image/png;base64,AAAA"/></svg>'
        )
        with self.assertRaises(SystemExit):
            svg_asset.extract_svg(raster)

    def test_script_rejected(self):
        scripted = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'
            '<script>alert(1)</script></svg>'
        )
        with self.assertRaises(SystemExit):
            svg_asset.extract_svg(scripted)


class TestValidation(unittest.TestCase):
    def test_good_svg_validates(self):
        svg_asset.validate(GOOD)

    def test_malformed_xml_rejected(self):
        with self.assertRaises(SystemExit):
            svg_asset.validate('<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"</svg>')

    def test_wrong_root_rejected(self):
        with self.assertRaises(SystemExit):
            svg_asset.validate('<html xmlns="http://www.w3.org/1999/xhtml"></html>')

    def test_no_sizing_rejected(self):
        """Without viewBox or width/height the asset cannot scale predictably."""
        with self.assertRaises(SystemExit):
            svg_asset.validate('<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"/></svg>')

    def test_width_height_only_is_allowed(self):
        svg_asset.validate('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"></svg>')


class TestNotes(unittest.TestCase):
    def test_current_color_noted(self):
        svg = GOOD.replace('<circle', 'stroke="currentColor" fill="none"/><circle')
        self.assertTrue(any('currentColor' in n for n in svg_asset.notes(svg)))

    def test_text_noted(self):
        svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="1" y="1">A</text></svg>'
        self.assertTrue(any('text' in n for n in svg_asset.notes(svg)))

    def test_missing_dimensions_noted(self):
        self.assertTrue(any('width/height' in n for n in svg_asset.notes(GOOD)))

    def test_clean_svg_has_no_notes(self):
        clean = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><circle r="2" fill="#000"/></svg>'
        self.assertEqual(svg_asset.notes(clean), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
