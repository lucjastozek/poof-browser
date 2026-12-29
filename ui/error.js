// The page the browser writes into a tab whose navigation failed (see browser/error_page.rs). The four constants
// below are filled in when the page is written; everything else runs in the page itself.
(() => {
  const errorCode = /*ERROR_CODE*/;
  const webError = /*WEB_ERROR*/;
  const httpStatus = /*HTTP_STATUS*/;
  const failedUrl = /*FAILED_URL*/;

  const byId = (id) => document.getElementById(id);
  const webAddress = typeof failedUrl === "string" && /^https?:\/\//i.test(failedUrl);
  const hasHistory = window.history.length > 1;

  // What each kind of failure says. `lead` is the action the page puts first: going back when the page should not
  // be used or does not exist, trying again when the page may come back.
  const KINDS = {
    security: {
      heading: "Your connection isn't private",
      message:
        "The browser couldn't confirm who is answering for this address, so someone may be able to see or change what passes between you and the site.",
      hints: [
        "Go back. Don't sign in or enter payment details on this site.",
        "Check that your device's date and time are correct.",
        "On a work, school or public network, a filter may be inspecting secure connections.",
      ],
      lead: "back",
    },
    unreachable: {
      heading: "This site can't be reached",
      message: "The browser couldn't get an answer from the server for this address.",
      hints: [
        "Check the address for typos.",
        "Check your internet connection, VPN or proxy settings.",
        "The site may be down. Try again in a few minutes.",
      ],
      lead: "retry",
    },
    timeout: {
      heading: "The site took too long to answer",
      message: "The server didn't respond in time.",
      hints: [
        "Try again. Slow connections sometimes need a second attempt.",
        "Check your internet connection.",
      ],
      lead: "retry",
    },
    server: {
      heading: "The site is having a moment.",
      message: "The server ran into a problem while handling this request.",
      hints: [
        "Try again in a few minutes.",
        "If it keeps happening, the site's owner may need to fix it.",
      ],
      lead: "retry",
    },
    missing: {
      heading: "This page doesn't exist.",
      message: "The site is working, but it has no page at this address.",
      hints: [
        "Check the address for typos.",
        "Go back and follow a link from the site's home page.",
      ],
      lead: "back",
    },
    forbidden: {
      heading: "You can't open this page.",
      message: "The site is refusing to show this page to your browser.",
      hints: ["If you should have access, sign in or ask the site's owner."],
      lead: "back",
    },
    auth: {
      heading: "Sign-in is needed.",
      message: "This page needs valid sign-in details before it can open.",
      hints: [
        "Check the username and password you entered.",
        "Sign in on the site's own sign-in page, then come back to this address.",
      ],
      lead: "retry",
    },
    limited: {
      heading: "Too many requests for now.",
      message: "The site is limiting how often it can be visited.",
      hints: ["Wait a little while, then try again."],
      lead: "retry",
    },
    redirect: {
      heading: "This page kept sending you elsewhere.",
      message: "The site kept redirecting to another address, so the page never opened.",
      hints: [
        "Try the address again from the start.",
        "Clear cookies for this site, then try again.",
      ],
      lead: "retry",
    },
    client: {
      heading: "The site couldn't process this request.",
      message: "The request was rejected before the page could load.",
      hints: ["Go back and open the page again from the start."],
      lead: "back",
    },
    generic: {
      heading: "This page wandered out of reach.",
      message:
        "The connection didn't make it. Check the address or your connection, then give it another go.",
      hints: [],
      lead: "retry",
    },
  };

  // Technical lines for each browser error and HTTP status, shown under "Technical details".
  const networkMessages = {
    1: "The site's security certificate doesn't match this address.",
    2: "The site's security certificate has expired. Check your device's date and time.",
    3: "The site couldn't complete its certificate check.",
    4: "The site's security certificate has been revoked.",
    5: "The site's security certificate couldn't be verified. Don't enter sensitive information until the connection is secure.",
    6: "The server couldn't be reached.",
    7: "The connection took too long to answer.",
    8: "The server sent a response the browser couldn't understand.",
    9: "The connection was interrupted.",
    10: "The connection was reset before the page arrived.",
    11: "The connection was lost.",
    12: "The browser couldn't connect to the server.",
    13: "The browser couldn't find that address.",
    15: "The page's redirect couldn't be completed.",
    16: "Something unexpected interrupted the connection.",
    17: "The site needs valid sign-in credentials.",
    18: "The network proxy needs valid sign-in credentials.",
  };
  const httpMessages = {
    400: "The server couldn't understand this request.",
    401: "The server requires sign-in.",
    403: "The server says this page is off limits.",
    404: "The server couldn't find this page.",
    407: "The network proxy requires sign-in.",
    408: "The server took too long to respond.",
    410: "The server says this page has been permanently removed.",
    429: "This site is temporarily limiting requests.",
    451: "This page is unavailable for legal reasons.",
    500: "The server had an internal error.",
    502: "A server between you and the site returned an invalid response.",
    503: "The server is temporarily unavailable.",
    504: "A server between you and the site timed out.",
  };

  function kindOf() {
    if (httpStatus >= 400) {
      if (httpStatus === 401 || httpStatus === 407) return "auth";
      if (httpStatus === 403 || httpStatus === 451) return "forbidden";
      if (httpStatus === 404 || httpStatus === 410) return "missing";
      if (httpStatus === 408) return "timeout";
      if (httpStatus === 429) return "limited";
      if (httpStatus >= 500) return "server";
      return "client";
    }
    // Certificate problems (1 to 5) come first: the page must not look like a network fault.
    if (webError >= 1 && webError <= 5) return "security";
    switch (webError) {
      case 6:
      case 9:
      case 10:
      case 11:
      case 12:
      case 13:
        return "unreachable";
      case 7:
        return "timeout";
      case 8:
        return "server";
      case 15:
        return "redirect";
      case 17:
      case 18:
        return "auth";
      default:
        return "generic";
    }
  }

  const kind = kindOf();
  const copy = KINDS[kind];
  const heading =
    kind === "missing" && httpStatus === 410 ? "This page has been removed." : copy.heading;

  byId("error-number").textContent = errorCode;
  byId("heading").textContent = heading;
  byId("message").textContent = copy.message;
  byId("address").textContent = failedUrl || "Address unavailable";
  byId("details-copy").textContent =
    httpStatus >= 400
      ? httpMessages[httpStatus] || `The server responded with HTTP ${httpStatus}.`
      : networkMessages[webError] || "The browser couldn't complete this request.";
  byId("error-code").textContent =
    httpStatus >= 400 ? `HTTP ${httpStatus}` : `${errorCode} · code ${webError}`;
  document.title = `${heading} · poof`;

  const hints = byId("hints");
  hints.replaceChildren(
    ...copy.hints.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }),
  );
  hints.hidden = copy.hints.length === 0;

  const retry = byId("retry");
  const back = byId("go-back");
  back.disabled = !hasHistory;
  const backLeads = copy.lead === "back" && hasHistory;
  retry.className = `button ${backLeads ? "secondary" : "primary"}`;
  back.className = `button ${backLeads ? "primary" : "secondary"}`;

  retry.addEventListener("click", () => {
    // Load the failed address again, rather than reloading this error document.
    if (webAddress) window.location.replace(failedUrl);
    else window.location.reload();
  });
  back.addEventListener("click", () => window.history.back());
})();
