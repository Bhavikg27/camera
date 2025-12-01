const videoElement = document.getElementById('input_video');
const canvasElement = document.getElementById('output_canvas');
const canvasCtx = canvasElement.getContext('2d');
const loadingElement = document.getElementById('loading');
const hud = document.getElementById('hud');
const scoreElement = document.getElementById('score');
const healthBar = document.getElementById('health-bar');
const gameScreen = document.getElementById('game-screen');
const startBtn = document.getElementById('start-btn');

// --- Game State ---
let gameState = 'START'; // START, PLAYING, GAMEOVER
let score = 0;
let health = 100;
let lastSpawnTime = 0;
let spawnInterval = 2000;
let difficultyMultiplier = 1;

// --- Matter.js Setup ---
const Engine = Matter.Engine,
    Render = Matter.Render,
    Runner = Matter.Runner,
    Bodies = Matter.Bodies,
    Composite = Matter.Composite,
    Events = Matter.Events,
    Body = Matter.Body,
    Vector = Matter.Vector;

const engine = Engine.create();
engine.world.gravity.y = 0;
engine.world.gravity.x = 0;

// Entities
let coreBody;
const enemies = [];
const particles = [];

// --- Canvas & Quality Setup ---
function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvasElement.width = window.innerWidth * dpr;
    canvasElement.height = window.innerHeight * dpr;
    canvasElement.style.width = `${window.innerWidth}px`;
    canvasElement.style.height = `${window.innerHeight}px`;
    canvasCtx.scale(dpr, dpr);

    if (coreBody) {
        Body.setPosition(coreBody, { x: window.innerWidth / 2, y: window.innerHeight / 2 });
    }
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas(); // Initial call

// --- Game Logic ---

function initGame() {
    Composite.clear(engine.world);
    enemies.length = 0;
    particles.length = 0;
    score = 0;
    health = 100;
    difficultyMultiplier = 1;
    spawnInterval = 2000;
    updateUI();

    // Create Core
    coreBody = Bodies.circle(window.innerWidth / 2, window.innerHeight / 2, 40, {
        isStatic: true,
        label: 'core',
        render: { fillStyle: '#00ffcc', strokeStyle: '#fff', lineWidth: 5 }
    });
    Composite.add(engine.world, coreBody);
}

function spawnEnemy() {
    const edge = Math.floor(Math.random() * 4);
    let x, y;
    const size = Math.random() * 20 + 10;
    const buffer = 50;

    switch (edge) {
        case 0: x = Math.random() * window.innerWidth; y = -buffer; break;
        case 1: x = window.innerWidth + buffer; y = Math.random() * window.innerHeight; break;
        case 2: x = Math.random() * window.innerWidth; y = window.innerHeight + buffer; break;
        case 3: x = -buffer; y = Math.random() * window.innerHeight; break;
    }

    const enemy = Bodies.circle(x, y, size, {
        label: 'enemy',
        frictionAir: 0.01,
        restitution: 0.8,
        render: { fillStyle: '#ff0055' }
    });

    const dx = (window.innerWidth / 2) - x;
    const dy = (window.innerHeight / 2) - y;
    const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.002 * size);
    Body.applyForce(enemy, { x: x, y: y }, force);

    enemies.push(enemy);
    Composite.add(engine.world, enemy);
}

function createExplosion(x, y, color) {
    for (let i = 0; i < 8; i++) {
        const particle = {
            x: x,
            y: y,
            vx: (Math.random() - 0.5) * 10,
            vy: (Math.random() - 0.5) * 10,
            life: 1.0,
            color: color
        };
        particles.push(particle);
    }
}

function updateGameLogic(timestamp) {
    if (gameState !== 'PLAYING') return;

    if (timestamp - lastSpawnTime > spawnInterval) {
        spawnEnemy();
        lastSpawnTime = timestamp;
        spawnInterval = Math.max(500, spawnInterval * 0.98);
        difficultyMultiplier += 0.01;
    }

    const corePos = coreBody.position;
    enemies.forEach((enemy, index) => {
        const dx = corePos.x - enemy.position.x;
        const dy = corePos.y - enemy.position.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist > 50) {
            const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.00005 * enemy.mass);
            Body.applyForce(enemy, enemy.position, force);
        }

        if (Matter.Collision.collides(coreBody, enemy)) {
            health -= 10;
            createExplosion(enemy.position.x, enemy.position.y, '#ff0055');
            Composite.remove(engine.world, enemy);
            enemies.splice(index, 1);
            updateUI();

            if (health <= 0) {
                gameOver();
            }
        }

        if (enemy.position.x < -200 || enemy.position.x > window.innerWidth + 200 ||
            enemy.position.y < -200 || enemy.position.y > window.innerHeight + 200) {
            Composite.remove(engine.world, enemy);
            enemies.splice(index, 1);
        }
    });
}

function updateUI() {
    scoreElement.innerText = Math.floor(score);
    healthBar.style.width = `${Math.max(0, health)}%`;
}

function gameOver() {
    gameState = 'GAMEOVER';
    gameScreen.classList.remove('hidden');
    gameScreen.innerHTML = `
        <h1 class="glitch" data-text="GAME OVER">GAME OVER</h1>
        <p>FINAL SCORE: ${Math.floor(score)}</p>
        <button onclick="startGame()">RETRY</button>
    `;
    hud.style.display = 'none';
}

function startGame() {
    gameState = 'PLAYING';
    gameScreen.classList.add('hidden');
    hud.style.display = 'block';
    initGame();
}

startBtn.addEventListener('click', startGame);
window.startGame = startGame;

// --- MediaPipe & Interaction ---

const hands = new Hands({
    locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
    }
});

hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
});

hands.onResults((results) => {
    // Clear canvas
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // 1. Draw Video (Mirrored)
    // We want the video to fill the screen.
    // We are already scaled by DPR.
    // To mirror: translate width, scale -1, 1.
    canvasCtx.translate(window.innerWidth, 0);
    canvasCtx.scale(-1, 1);
    canvasCtx.drawImage(results.image, 0, 0, window.innerWidth, window.innerHeight);

    // 2. Draw Hands (Still in mirrored context!)
    if (results.multiHandLandmarks && gameState === 'PLAYING') {
        for (const landmarks of results.multiHandLandmarks) {
            drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, { color: 'rgba(0, 255, 204, 0.5)', lineWidth: 2 });
            drawLandmarks(canvasCtx, landmarks, { color: '#00ffcc', lineWidth: 1, radius: 3 });
        }
    }

    // Restore context for Game Objects (We want game objects to be drawn normally, NOT mirrored)
    // Wait, if we draw game objects in a mirrored context, text/shapes might be flipped?
    // Circles are fine. Text is not.
    // Also, our coordinate system for physics is "Screen Space".
    // If we interact with mirrored hands, we need to map the hand coordinates to screen space correctly.
    canvasCtx.restore();

    // 3. Game Loop Updates
    updateGameLogic(performance.now());
    Engine.update(engine, 1000 / 60);

    // 4. Hand Interactions (Logic)
    if (results.multiHandLandmarks && gameState === 'PLAYING') {
        for (const landmarks of results.multiHandLandmarks) {
            const indexTip = landmarks[8];
            const thumbTip = landmarks[4];
            const palm = landmarks[0];

            // Calculate Screen Coordinates
            // Since we drew the video mirrored, the visual "Left" is the camera's "Right".
            // MediaPipe x is 0..1 (Left..Right of camera image).
            // If we mirror, x=0 (Camera Left) becomes Screen Right.
            // So ScreenX = (1 - x) * width.

            const palmX = (1 - palm.x) * window.innerWidth;
            const palmY = palm.y * window.innerHeight;

            const indexX = (1 - indexTip.x) * window.innerWidth;
            const indexY = indexTip.y * window.innerHeight;

            const thumbX = (1 - thumbTip.x) * window.innerWidth;
            const thumbY = thumbTip.y * window.innerHeight;

            const pinchDist = Math.hypot(indexX - thumbX, indexY - thumbY);
            const isPinching = pinchDist < 50;

            if (isPinching) {
                // Visual Indicator (Drawn in normal context)
                canvasCtx.beginPath();
                canvasCtx.arc(indexX, indexY, 30, 0, 2 * Math.PI);
                canvasCtx.strokeStyle = '#ff00ff';
                canvasCtx.lineWidth = 3;
                canvasCtx.stroke();

                enemies.forEach(enemy => {
                    const dx = indexX - enemy.position.x;
                    const dy = indexY - enemy.position.y;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist < 300) {
                        const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.001 * enemy.mass);
                        Body.applyForce(enemy, enemy.position, force);
                    }
                });

            } else {
                // Visual Indicator
                canvasCtx.beginPath();
                canvasCtx.arc(palmX, palmY, 80, 0, 2 * Math.PI);
                canvasCtx.fillStyle = 'rgba(0, 255, 204, 0.2)';
                canvasCtx.fill();

                enemies.forEach(enemy => {
                    const dx = enemy.position.x - palmX;
                    const dy = enemy.position.y - palmY;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist < 150) {
                        const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.02 * enemy.mass);
                        Body.applyForce(enemy, enemy.position, force);
                    }
                });
            }
        }
    }

    // 5. Render Game Objects (Normal Context)
    if (gameState !== 'START') {
        canvasCtx.beginPath();
        canvasCtx.arc(coreBody.position.x, coreBody.position.y, coreBody.circleRadius, 0, 2 * Math.PI);
        canvasCtx.fillStyle = '#00ffcc';
        canvasCtx.shadowBlur = 20;
        canvasCtx.shadowColor = '#00ffcc';
        canvasCtx.fill();
        canvasCtx.shadowBlur = 0;
    }

    enemies.forEach(enemy => {
        canvasCtx.beginPath();
        canvasCtx.arc(enemy.position.x, enemy.position.y, enemy.circleRadius, 0, 2 * Math.PI);
        canvasCtx.fillStyle = '#ff0055';
        canvasCtx.strokeStyle = '#fff';
        canvasCtx.lineWidth = 2;
        canvasCtx.fill();
        canvasCtx.stroke();
    });

    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.05;

        if (p.life <= 0) {
            particles.splice(i, 1);
        } else {
            canvasCtx.globalAlpha = p.life;
            canvasCtx.fillStyle = p.color;
            canvasCtx.fillRect(p.x, p.y, 4, 4);
            canvasCtx.globalAlpha = 1.0;
        }
    }

    if (gameState === 'PLAYING') {
        score += 0.1;
        updateUI();
    }
});

// Camera Setup
const camera = new Camera(videoElement, {
    onFrame: async () => {
        await hands.send({ image: videoElement });
    },
    width: 1280, // High quality
    height: 720
});
camera.start();
