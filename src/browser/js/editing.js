(() => {
  let a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement)
    a = a.shadowRoot.activeElement;
  return !!(
    a &&
    (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(a.tagName))
  );
})();
