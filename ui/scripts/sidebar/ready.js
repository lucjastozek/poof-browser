// The native side restores the space only once this UI can take its first state; the local time
// drives the space schedule.
window.addEventListener(
  "load",
  () => {
    const d = new Date();
    send({ cmd: "ready", local_min: d.getHours() * 60 + d.getMinutes() });
  },
  { once: true },
);
