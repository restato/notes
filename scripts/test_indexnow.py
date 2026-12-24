import unittest
import indexnow

class Notifications(unittest.TestCase):
    def test_only_changed_public_html(self):
        self.assertEqual(indexnow.changed_urls(["scripts/a.py","search.html","data.json","404.html","images/a.png"]),[])
        self.assertEqual(indexnow.changed_urls(["post.html","post.html","../bad.html","images/foo.html","search.html"]),[
            "https://notes.restatolabs.com/archive.html","https://notes.restatolabs.com/","https://notes.restatolabs.com/post.html"])
