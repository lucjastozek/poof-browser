let heightBase;
const palette = [
  "#D64933",
  "#FA8334",
  "#EA9010",
  "#2D854A",
  "#14591D",
  "#3587A4",
  "#23B5D3",
  "#70587C",
  "#573280",
  "#832232",
  "#DA4167",
  "#E87461",
];
const brickPalette = [
  "#A799B7",
  "#E08E45",
  "#8E4A49",
  "#AC3931",
  "#B89F94",
  "#A69A91",
  "#CABAAB",
  "#8B857D",
  "#9F8B7E",
  "#887F7D",
  "#B1A297",
  "#938F87",
  "#7D746C",
];
let brickHeight;
let brickWidth;
let gap;

function setup() {
  createCanvas(windowWidth, windowHeight).parent("pattern");
  noLoop();
  layoutBricks();
}

function layoutBricks() {
  heightBase = height / 11;
  brickHeight = heightBase / 5;
  brickWidth = width / 27;
  gap = width * 0.015;
}

/* Every other brick row starts half a brick further along, so the joints stagger. */
function nextRowOffset(startX) {
  return startX === 0 ? startX - brickWidth / 2 : startX + brickWidth / 2;
}

function drawBricks(y, startX) {
  strokeWeight(min(width, height) / 400);

  for (
    let posY = y;
    posY + brickHeight <= y + heightBase + 1;
    posY += brickHeight
  ) {
    for (let posX = startX; posX <= width; posX += brickWidth) {
      stroke("#050505");
      fill("#7D746C");
      rect(posX, posY, brickWidth, brickHeight);

      const c = random(brickPalette);
      fill(c + "11");
      rect(posX, posY, brickWidth, brickHeight);

      push();
      stroke("#7D746C27");
      const grad = drawingContext.createLinearGradient(
        posX,
        posY,
        posX,
        posY + brickHeight,
      );
      grad.addColorStop(0, c + "55");
      grad.addColorStop(1, "#27272755");
      drawingContext.fillStyle = grad;
      rect(posX, posY, brickWidth, brickHeight);
      pop();
    }

    startX = nextRowOffset(startX);
  }
}

function drawBalcony(x, y, w) {
  const startY = y + heightBase * 0.7;
  const endY = y + heightBase * 1.5;

  stroke("#272727");
  strokeWeight(min(width, height) / 400);
  fill("#27272766");
  rect(x, startY, w, heightBase * 0.8);

  noFill();
  for (let posX = x; posX <= x + w + 1; posX += w / 10) {
    line(posX, startY, posX, endY);
  }
}

/* Splits the facade into windows until none is wider than `minWidth`. Each split leaves a gap, and the
   narrower part of each split gets the balcony. */
function splitWindows(windows, minWidth) {
  let current = windows;
  while ([...current].sort((a, b) => b.w - a.w)[0].w > minWidth) {
    const next = [];
    for (const win of current) {
      if (win.w < minWidth) {
        next.push(win);
        continue;
      }
      const share = random(0.3, 0.6);
      const w1 = win.w * share - gap / 2;
      const w2 = win.w * (1 - share) - gap / 2;
      const left = { ...win, w: w1 };
      const right = { ...win, w: w2, x: win.x + w1 + gap };
      left.balcony = share < 0.5;
      right.balcony = !left.balcony;
      next.push(left, right);
    }
    current = next;
  }
  return current;
}

function drawWindow(win, tall) {
  const x = win.x;
  const w = win.w;
  const frameH = tall - min(width, height) / 200;
  const frameBottom = win.y + tall - min(width, height) / 200;

  strokeWeight(min(width, height) / 100);
  stroke("#272727");
  fill("#646464");
  rect(x, win.y, w, frameH);

  push();
  const c = random(palette);
  const grad = drawingContext.createLinearGradient(x, win.y, x, frameBottom);
  grad.addColorStop(0, c + "ff");
  grad.addColorStop(1, c + "7f");
  drawingContext.fillStyle = grad;
  noStroke();
  rect(x, win.y, w, frameH);
  pop();

  noStroke();
  fill(random(palette) + "7f");
  rect(x, win.y, w, frameH);
  triangle(x, win.y, x, frameBottom, x + w, frameBottom);
}

function drawWindows(y) {
  const i = width > height ? 8 : 5;
  const facade = { x: width * 0.05, y, w: width * 0.9, balcony: false };
  const windows = splitWindows([facade], width / i);

  for (const win of windows) {
    drawWindow(win, win.balcony ? heightBase * 1.5 : heightBase);
  }
  for (const win of windows) {
    if (win.balcony) {
      drawBalcony(win.x, y, win.w);
    }
  }
}

function draw() {
  background("#7D746C");
  let startX = 0;

  for (let y = 0; y <= height; y += heightBase) {
    drawBricks(y, startX);
    startX = nextRowOffset(startX);
  }

  for (
    let y = heightBase - heightBase * 0.25;
    y + heightBase <= height + 1;
    y += heightBase * 2
  ) {
    drawWindows(y);
  }
}

function mousePressed() {
  draw();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  layoutBricks();
  draw();
}
