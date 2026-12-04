let heightBase;
let brickColor;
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
  heightBase = height / 11;
  noLoop();
  brickColor = random(brickPalette);
  brickHeight = heightBase / 5;
  brickWidth = width / 27;
  gap = width * 0.015;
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
      stroke("#7D746C" + "27");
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

    if (startX === 0) {
      startX -= brickWidth / 2;
    } else {
      startX += brickWidth / 2;
    }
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

function drawWindows(y) {
  let windows = [
    {
      x: width * 0.05,
      y,
      w: width * 0.9,
      balcony: false,
    },
  ];
  const i = width > height ? 8 : 5;

  while ([...windows].sort((a, b) => b.w - a.w)[0].w > width / i) {
    const newWindows = [];

    for (const window of windows) {
      if (window.w < width / i) {
        newWindows.push(window);
        continue;
      }

      const randomWidth = random(0.3, 0.6);
      const w1 = window.w * randomWidth - gap / 2;
      const w2 = window.w * (1 - randomWidth) - gap / 2;
      const newWindow1 = { ...window, w: w1 };
      const newWindow2 = { ...window, w: w2, x: window.x + w1 + gap };

      if (randomWidth < 0.5) {
        newWindow1.balcony = true;
        newWindow2.balcony = false;
      } else {
        newWindow2.balcony = true;
        newWindow1.balcony = false;
      }

      newWindows.push(newWindow1, newWindow2);
    }
    windows = newWindows;
  }

  for (const window of windows) {
    const windowHeight = window.balcony ? heightBase * 1.5 : heightBase;
    const x = window.x;
    const w = window.w;

    strokeWeight(min(width, height) / 100);
    stroke("#272727");
    fill("#646464");
    rect(x, window.y, w, windowHeight - min(width, height) / 200);

    push();
    const c = random(palette);
    const grad = drawingContext.createLinearGradient(
      x,
      window.y,
      x,
      window.y + windowHeight - min(width, height) / 200,
    );
    grad.addColorStop(0, c + "ff");
    grad.addColorStop(1, c + "7f");
    drawingContext.fillStyle = grad;
    noStroke();
    rect(x, window.y, w, windowHeight - min(width, height) / 200);
    pop();

    noStroke();
    const tint = random(palette) + "7f";
    fill(tint);
    rect(x, window.y, w, windowHeight - min(width, height) / 200);
    triangle(
      x,
      window.y,
      x,
      window.y + windowHeight - min(width, height) / 200,
      x + w,
      window.y + windowHeight - min(width, height) / 200,
    );
  }

  for (const window of windows) {
    if (window.balcony) {
      drawBalcony(window.x, y, window.w);
    }
  }
}

function draw() {
  background("#7D746C");
  let startX = 0;

  for (let y = 0; y <= height; y += heightBase) {
    drawBricks(y, startX);
    if (startX === 0) {
      startX -= brickWidth / 2;
    } else {
      startX += brickWidth / 2;
    }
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
  heightBase = height / 11;
  brickHeight = heightBase / 5;
  brickWidth = width / 27;
  gap = width * 0.015;
  draw();
}
