let color;
let palette;

function setup() {
  createCanvas(windowWidth, windowHeight).parent("pattern");
  noLoop();
  noFill();
  noStroke();
  palette = [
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
}

function drawStroke(x, y, side, variant) {
  stroke("#050505");
  strokeWeight(side / 10);

  if (variant === 1) {
    arc(x - side / 2, y - side / 2, side, side, 0, HALF_PI);
    arc(x + side / 2, y + side / 2, side, side, PI, PI * 1.5);
  } else {
    arc(x + side / 2, y - side / 2, side, side, HALF_PI, PI);
    arc(x - side / 2, y + side / 2, side, side, PI * 1.5, PI * 2);
  }

  noStroke();
}

function makeTile(x, y, side) {
  rectMode(CENTER);
  square(x, y, side);

  if (random([1, 2]) === 1) {
    drawStroke(x, y, side, 1);
  } else {
    drawStroke(x, y, side, 2);
  }
}

function draw() {
  background("#fffbe6");
  color = random(palette);

  const side = min(width, height) / 10;

  for (let x = 0; x <= width + side; x += side) {
    for (let y = 0; y <= height + side; y += side) {
      makeTile(x, y, side);
    }
  }

  for (let i = 0; i < 3; i += 1) {
    for (let x = 0; x <= width + side; x += side) {
      for (let y = 0; y <= height + side; y += side) {
        fill(
          random(palette) +
            random(["55", "66", "77", "88", "99", "aa", "bb", "cc", "dd"]),
        );
        const start = random([0, HALF_PI, PI, PI * 1.5, PI * 2]);
        const end = random([0, HALF_PI, PI, PI * 1.5, PI * 2]);
        arc(x - side / 2, y - side / 2, side / 2, side / 2, start, end);
        noFill();
      }
    }
  }
}

function mouseClicked() {
  draw();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  draw();
}
