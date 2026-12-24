import gzip

import httpx

from crawl_server.commoncrawl import domain_rank

HEADER = "#harmonicc_pos\t#harmonicc_val\t#pr_pos\t#pr_val\t#host_rev\t#n_hosts\n"
ROWS = "1\t3.1E7\t1\t0.016\tcom.googleapis\t5669\n2\t3.0E7\t3\t0.008\torg.example\t12\n3\t2.9E7\t2\t0.007\torg.example2\t1\n"


def _client(body=None):
    seen = []

    def handler(request):
        seen.append(str(request.url))
        if request.url.path == "/graphinfo.json":
            return httpx.Response(200, json=[{"id": "cc-main-2026-oct-nov-dec"}])
        return httpx.Response(200, stream=httpx.ByteStream(body if body is not None else gzip.compress((HEADER + ROWS).encode())))

    return httpx.Client(transport=httpx.MockTransport(handler)), seen


def test_reads_the_ranks_of_a_domain_from_the_latest_release():
    client, seen = _client()

    data = domain_rank("www.example.org", client)["data"]

    assert data["domain"] == "example.org" and data["release"] == "cc-main-2026-oct-nov-dec"
    assert (data["harmonicRank"], data["pageRankRank"], data["hosts"], data["found"]) == (2, 3, 12, True)
    assert seen[-1].endswith("/cc-main-2026-oct-nov-dec/domain/cc-main-2026-oct-nov-dec-domain-ranks.txt.gz")


def test_a_domain_that_is_not_in_a_fully_read_file_is_absent():
    client, _ = _client()

    data = domain_rank("missing.org", client)["data"]

    assert data["found"] is False and data["complete"] is True and data["lastRankRead"] == 3


def test_stops_at_the_download_limit_and_says_how_far_it_read():
    # Incompressible filler makes the file larger than the limit.
    import os

    rows = "".join(f"{i}\t1\t{i}\t1\torg.{os.urandom(40).hex()}\t1\n" for i in range(1, 30000))
    client, _ = _client(gzip.compress((HEADER + rows).encode()))

    result = domain_rank("example.org", client, max_mb=1)

    data = result["data"]
    assert data["found"] is None and data["complete"] is False and 0 < data["lastRankRead"] < 29999
    assert "not in the part read" in result["warnings"][0]


def test_refuses_a_bad_domain_or_release_without_a_request():
    client, seen = _client()

    assert domain_rank("exa mple/..", client)["errors"][0]["code"] == "INVALID_INPUT"
    assert domain_rank("example.org", client, release="../x")["errors"][0]["code"] == "INVALID_INPUT"
    assert seen == []
