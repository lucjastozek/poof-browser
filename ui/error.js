(() => {
  const errorCode = /*ERROR_CODE*/;
  const webError = /*WEB_ERROR*/;
  const httpStatus = /*HTTP_STATUS*/;
  const failedUrl = /*FAILED_URL*/;

  document.getElementById("error-number").textContent = errorCode;
  document.getElementById("address").textContent = failedUrl || "Address unavailable";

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
    408: "The server took too long to respond.",
    429: "This site is temporarily limiting requests.",
    500: "The server had an internal error.",
    502: "A server between you and the site returned an invalid response.",
    503: "The server is temporarily unavailable.",
    504: "A server between you and the site timed out.",
  };
  document.getElementById("heading").textContent =
    httpStatus === 404
      ? "This page doesn't exist."
      : httpStatus >= 500
        ? "The site is having a moment."
        : "This page wandered out of reach.";
  document.getElementById("message").textContent =
    httpStatus >= 400
      ? "The address is valid, but the site couldn't serve this page."
      : "The connection didn't make it. Check the address or your connection, then give it another go.";
  document.getElementById("details-copy").textContent =
    httpMessages[httpStatus] ||
    (httpStatus >= 400
      ? `The server responded with HTTP ${httpStatus}.`
      : networkMessages[webError] || "The browser couldn't complete this request.");
  document.getElementById("error-code").textContent =
    httpStatus >= 400
      ? `HTTP response status ${httpStatus}`
      : `WebView2 network status ${errorCode}`;
  document.title = errorCode + " · poof";

  document.getElementById("retry").addEventListener("click", () => {
    window.location.reload();
  });
  const back = document.getElementById("go-back");
  back.disabled = window.history.length <= 1;
  back.addEventListener("click", () => window.history.back());
})();
