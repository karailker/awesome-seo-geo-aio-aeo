import ssl

import httpx
import pytest

from crawl_server import sitemap
from crawl_server.transport import check_transport


@pytest.fixture(autouse=True)
def no_rate_wait(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)


def _check(routes, cert=lambda host: "2027-03-01T00:00:00+00:00"):
    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        status, headers = routes[f"{request.url.scheme}://{request.url.host}"]
        return httpx.Response(status, headers=headers)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        return check_transport("https://example.com/any/path", client, cert_lookup=cert)


def test_reports_redirects_security_headers_and_certificate_expiry():
    result = _check({
        "https://example.com": (200, {"strict-transport-security": "max-age=100", "content-security-policy": "frame-ancestors 'none'"}),
        "http://example.com": (301, {"location": "https://example.com/"}),
        "https://www.example.com": (301, {"location": "https://example.com/"}),
    })

    data = result["data"]
    assert result["ok"] is True
    assert data["origin"] == "https://example.com"
    assert data["httpToHttps"] == {"status": 301, "location": "https://example.com/", "redirectsToHttps": True}
    assert data["alternateHost"] == {"url": "https://www.example.com/", "status": 301, "location": "https://example.com/"}
    assert data["headers"]["strict-transport-security"] == "max-age=100"
    assert data["headers"]["referrer-policy"] is None
    assert data["tls"] == {"valid": True, "expires": "2027-03-01T00:00:00+00:00", "error": None}


def test_marks_unreachable_hosts_and_a_bad_certificate_without_guessing():
    def bad_cert(host):
        raise ssl.SSLCertVerificationError("certificate has expired")

    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        raise httpx.ConnectError("no route")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        data = check_transport("https://www.example.com", client, cert_lookup=bad_cert)["data"]

    assert data["tls"]["valid"] is False
    assert data["headers"] is None
    assert data["httpToHttps"] is None
    assert data["alternateHost"] is None
