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
let shieldEnergy = 100; // Anti-camping mechanic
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

// --- Audio Setup ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const soundEnabled = true;

const sounds = {
    start: { type: 'sine', freq: 440, duration: 0.5, vol: 0.1 },
    spawn: { type: 'triangle', freq: 150, duration: 0.2, vol: 0.05 },
    push: { type: 'sawtooth', freq: 100, duration: 0.3, vol: 0.1, slide: -50 },
    grab: { type: 'sine', freq: 800, duration: 0.1, vol: 0.1 },
    explosion: { type: 'sawtooth', freq: 50, duration: 0.4, vol: 0.2, noise: true },
    damage: { type: 'square', freq: 100, duration: 0.3, vol: 0.2, slide: -50 },
    gameover: { type: 'sawtooth', freq: 50, duration: 2.0, vol: 0.3, slide: -20 }
};

function playSound(name) {
    if (!soundEnabled || audioCtx.state === 'suspended') {
        audioCtx.resume();
    }

    const s = sounds[name];
    if (!s) return;

    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.type = s.type;
    osc.frequency.setValueAtTime(s.freq, audioCtx.currentTime);

    if (s.slide) {
        osc.frequency.linearRampToValueAtTime(Math.max(10, s.freq + s.slide), audioCtx.currentTime + s.duration);
    }

    gainNode.gain.setValueAtTime(s.vol, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + s.duration);

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + s.duration);
}

// Entities
let coreBody;
const enemies = [];
const particles = [];
const powerups = [];
const drawnLines = [];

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
    powerups.length = 0;
    drawnLines.length = 0;
    score = 0;
    health = 100;
    shieldEnergy = 100;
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
    const buffer = 50;

    switch (edge) {
        case 0: x = Math.random() * window.innerWidth; y = -buffer; break;
        case 1: x = window.innerWidth + buffer; y = Math.random() * window.innerHeight; break;
        case 2: x = Math.random() * window.innerWidth; y = window.innerHeight + buffer; break;
        case 3: x = -buffer; y = Math.random() * window.innerHeight; break;
    }

    // Enemy Types
    const rand = Math.random();
    let type = 'standard';
    let size = 20;
    let color = '#ff0055';
    let speed = 0.002;
    let mass = 1;

    if (rand < 0.2) {
        type = 'dasher';
        size = 15;
        color = '#ffcc00'; // Yellow
        speed = 0.004; // Fast
        mass = 0.5;
    } else if (rand < 0.4) {
        type = 'tank';
        size = 40;
        color = '#8800ff'; // Purple
        speed = 0.0008; // Slow
        mass = 3;
    } else {
        // Standard
        size = Math.random() * 20 + 15;
        speed = 0.002;
    }

    const enemy = Bodies.circle(x, y, size, {
        label: 'enemy',
        frictionAir: 0.01,
        restitution: 0.8,
        density: 0.001 * mass,
        render: { fillStyle: color },
        plugin: { type: type, speed: speed }
    });

    const dx = (window.innerWidth / 2) - x;
    const dy = (window.innerHeight / 2) - y;
    const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), speed * size * difficultyMultiplier);
    Body.applyForce(enemy, { x: x, y: y }, force);

    enemies.push(enemy);
    Composite.add(engine.world, enemy);
    playSound('spawn');
}

function spawnPowerup() {
    const edge = Math.floor(Math.random() * 4);
    let x, y;
    const size = 20;
    const buffer = 50;

    switch (edge) {
        case 0: x = Math.random() * window.innerWidth; y = -buffer; break;
        case 1: x = window.innerWidth + buffer; y = Math.random() * window.innerHeight; break;
        case 2: x = Math.random() * window.innerWidth; y = window.innerHeight + buffer; break;
        case 3: x = -buffer; y = Math.random() * window.innerHeight; break;
    }

    const type = Math.random() < 0.5 ? 'health' : 'shield';
    const color = type === 'health' ? '#00ff00' : '#0000ff';

    const powerup = Bodies.circle(x, y, size, {
        label: 'powerup',
        frictionAir: 0.01,
        restitution: 0.8,
        render: { fillStyle: color },
        plugin: { type: type }
    });

    const dx = (window.innerWidth / 2) - x;
    const dy = (window.innerHeight / 2) - y;
    const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.001 * size);
    Body.applyForce(powerup, { x: x, y: y }, force);

    powerups.push(powerup);
    Composite.add(engine.world, powerup);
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
        difficultyMultiplier += 0.005;

        if (Math.random() < 0.2) spawnPowerup();
    }

    // Shield Energy Regeneration
    if (shieldEnergy < 100) {
        shieldEnergy += 0.1;
    }

    const corePos = coreBody.position;
    const coreRadius = coreBody.circleRadius;

    // Enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
        const enemy = enemies[i];
        const dx = corePos.x - enemy.position.x;
        const dy = corePos.y - enemy.position.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        // Dynamic Damage Logic
        if (dist < coreRadius + enemy.circleRadius) {
            const speed = Vector.magnitude(enemy.velocity);
            // Damage = Base(5) + (Mass * Speed * Factor)
            // Tank: Mass 3, Speed low -> High damage
            // Dasher: Mass 0.5, Speed high -> Med damage
            const damage = Math.max(5, Math.floor(enemy.mass * speed * 8));

            health -= damage;
            playSound('damage');
            createExplosion(enemy.position.x, enemy.position.y, enemy.render.fillStyle);
            Composite.remove(engine.world, enemy);
            enemies.splice(i, 1);

            coreBody.render.fillStyle = '#ff0000';
            setTimeout(() => { if (coreBody) coreBody.render.fillStyle = '#00ffcc'; }, 100);

            if (health <= 0) gameOver();
            updateUI();
            continue;
        }

        if (dist > 50) {
            const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.00005 * enemy.mass);
            Body.applyForce(enemy, enemy.position, force);

            if (enemy.position.x < -200 || enemy.position.x > window.innerWidth + 200 ||
                enemy.position.y < -200 || enemy.position.y > window.innerHeight + 200) {
                Composite.remove(engine.world, enemy);
                enemies.splice(i, 1);
            }
        }
    }

    // Powerups
    for (let i = powerups.length - 1; i >= 0; i--) {
        const p = powerups[i];
        const dx = corePos.x - p.position.x;
        const dy = corePos.y - p.position.y;

        const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.00005 * p.mass);
        Body.applyForce(p, p.position, force);

        if (p.position.x < -200 || p.position.x > window.innerWidth + 200 ||
            p.position.y < -200 || p.position.y > window.innerHeight + 200) {
            Composite.remove(engine.world, p);
            powerups.splice(i, 1);
        }
    }

    // Drawn Lines
    for (let i = drawnLines.length - 1; i >= 0; i--) {
        const line = drawnLines[i];
        line.life -= 0.01;
        if (line.life <= 0) {
            Composite.remove(engine.world, line.body);
            drawnLines.splice(i, 1);
        } else {
            line.body.render.opacity = line.life;
        }
    }
}

function updateUI() {
    scoreElement.innerText = Math.floor(score);
    healthBar.style.width = `${Math.max(0, health)}%`;
}

function gameOver() {
    gameState = 'GAMEOVER';
    playSound('gameover');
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
    playSound('start');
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

// Video Mapping State
let videoMapping = {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    videoWidth: 1280,
    videoHeight: 720,
    destW: 1280,
    destH: 720
};

function calculateVideoMapping() {
    const screenW = window.innerWidth;
    const screenH = window.innerHeight;
    const screenAspect = screenW / screenH;

    // Ensure we have valid video dimensions
    if (!videoMapping.videoWidth || !videoMapping.videoHeight) return;

    const videoAspect = videoMapping.videoWidth / videoMapping.videoHeight;

    if (screenAspect > videoAspect) {
        // Screen is wider: Fit width
        videoMapping.scale = screenW / videoMapping.videoWidth;
    } else {
        // Screen is taller: Fit height
        videoMapping.scale = screenH / videoMapping.videoHeight;
    }

    videoMapping.destW = videoMapping.videoWidth * videoMapping.scale;
    videoMapping.destH = videoMapping.videoHeight * videoMapping.scale;

    // Center the video (this produces negative offsets if video is larger than screen)
    videoMapping.offsetX = (screenW - videoMapping.destW) / 2;
    videoMapping.offsetY = (screenH - videoMapping.destH) / 2;
}

window.addEventListener('resize', () => {
    resizeCanvas();
    calculateVideoMapping();
});

// Helper to map Normalized MediaPipe coords to Screen Coords
function mapCoord(normX, normY) {
    const screenX = window.innerWidth - (videoMapping.offsetX + normX * videoMapping.destW);
    const screenY = videoMapping.offsetY + normY * videoMapping.destH;

    return { x: screenX, y: screenY };
}

// Pause Logic
const pauseBtn = document.getElementById('pause-btn');
let isPaused = false;

pauseBtn.addEventListener('click', () => {
    isPaused = !isPaused;
    pauseBtn.innerText = isPaused ? "RESUME" : "PAUSE";
    if (isPaused) {
        // Show paused state
        canvasCtx.save();
        canvasCtx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        canvasCtx.fillRect(0, 0, window.innerWidth, window.innerHeight);
        canvasCtx.fillStyle = '#fff';
        canvasCtx.font = '40px Courier New';
        canvasCtx.textAlign = 'center';
        canvasCtx.fillText("PAUSED", window.innerWidth / 2, window.innerHeight / 2);
        canvasCtx.restore();
    }
});

hands.onResults((results) => {
    if (isPaused) return;

    // Update mapping if video size changes
    if (results.image.width !== videoMapping.videoWidth || results.image.height !== videoMapping.videoHeight) {
        videoMapping.videoWidth = results.image.width;
        videoMapping.videoHeight = results.image.height;
        calculateVideoMapping();
    }

    // Recalculate every frame to be safe against resizes/layout shifts
    calculateVideoMapping();

    // Clear canvas
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // 1. Draw Video (Mirrored & Cropped/Scaled)
    canvasCtx.save();
    canvasCtx.translate(window.innerWidth, 0);
    canvasCtx.scale(-1, 1);

    // Draw using the calculated offsets and dimensions
    canvasCtx.drawImage(
        results.image,
        videoMapping.offsetX,
        videoMapping.offsetY,
        videoMapping.destW,
        videoMapping.destH
    );
    canvasCtx.restore();

    // 2. Draw Hands (Visual Debugging)
    if (results.multiHandLandmarks && gameState === 'PLAYING') {
        canvasCtx.save();
        for (const landmarks of results.multiHandLandmarks) {
            for (const connection of HAND_CONNECTIONS) {
                const p1 = mapCoord(landmarks[connection[0]].x, landmarks[connection[0]].y);
                const p2 = mapCoord(landmarks[connection[1]].x, landmarks[connection[1]].y);

                canvasCtx.beginPath();
                canvasCtx.moveTo(p1.x, p1.y);
                canvasCtx.lineTo(p2.x, p2.y);
                canvasCtx.strokeStyle = 'rgba(0, 255, 204, 0.5)';
                canvasCtx.lineWidth = 2;
                canvasCtx.stroke();
            }
            for (const lm of landmarks) {
                const p = mapCoord(lm.x, lm.y);
                canvasCtx.beginPath();
                canvasCtx.arc(p.x, p.y, 3, 0, 2 * Math.PI);
                canvasCtx.fillStyle = '#00ffcc';
                canvasCtx.fill();
            }
        }
        canvasCtx.restore();
    }

    // 3. Game Loop Updates
    updateGameLogic(performance.now());
    Engine.update(engine, 1000 / 60);

    // 4. Hand Interactions (Logic)
    if (results.multiHandLandmarks && gameState === 'PLAYING') {
        for (const landmarks of results.multiHandLandmarks) {
            const indexTip = mapCoord(landmarks[8].x, landmarks[8].y);
            const thumbTip = mapCoord(landmarks[4].x, landmarks[4].y);
            const middleTip = mapCoord(landmarks[12].x, landmarks[12].y);
            const palm = mapCoord(landmarks[0].x, landmarks[0].y);

            const pinchDist = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
            const isPinching = pinchDist < 50;

            const indexDist = Math.hypot(indexTip.x - palm.x, indexTip.y - palm.y);
            const middleDist = Math.hypot(middleTip.x - palm.x, middleTip.y - palm.y);
            const isPointing = indexDist > 100 && middleDist < 100;

            if (isPinching) {
                // Visual Indicator
                canvasCtx.beginPath();
                canvasCtx.arc(indexTip.x, indexTip.y, 30, 0, 2 * Math.PI);
                canvasCtx.strokeStyle = '#ff00ff';
                canvasCtx.lineWidth = 3;
                canvasCtx.stroke();

                if (Math.random() < 0.1) playSound('grab');

                enemies.forEach(enemy => {
                    const dx = indexTip.x - enemy.position.x;
                    const dy = indexTip.y - enemy.position.y;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist < 300) {
                        const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.001 * enemy.mass);
                        Body.applyForce(enemy, enemy.position, force);
                    }
                });

                // Collect Powerups
                powerups.forEach((p, i) => {
                    const dx = indexTip.x - p.position.x;
                    const dy = indexTip.y - p.position.y;
                    if (Math.sqrt(dx * dx + dy * dy) < 50) {
                        if (p.plugin.type === 'health') {
                            health = Math.min(100, health + 20);
                        } else {
                            // Shield: Push all enemies away
                            enemies.forEach(e => {
                                const push = Vector.mult(Vector.normalise({ x: e.position.x - indexTip.x, y: e.position.y - indexTip.y }), 0.05);
                                Body.applyForce(e, e.position, push);
                            });
                        }
                        Composite.remove(engine.world, p);
                        powerups.splice(i, 1);
                        playSound('grab');
                        updateUI();
                    }
                });

            } else if (isPointing) {
                // Drawing Logic
                canvasCtx.beginPath();
                canvasCtx.arc(indexTip.x, indexTip.y, 10, 0, 2 * Math.PI);
                canvasCtx.fillStyle = '#ffff00';
                canvasCtx.fill();

                if (Math.random() < 0.2) {
                    const wall = Bodies.circle(indexTip.x, indexTip.y, 10, {
                        isStatic: true,
                        render: { fillStyle: '#ffff00' }
                    });
                    Composite.add(engine.world, wall);
                    drawnLines.push({ body: wall, life: 1.0 });
                }

            } else {
                // SHIELD (PUSH) - Modified for Anti-Camping

                // Drain energy if using shield
                shieldEnergy = Math.max(0, shieldEnergy - 0.5);

                const shieldActive = shieldEnergy > 0;
                const shieldColor = shieldActive ? `rgba(0, 255, 204, ${0.2 * (shieldEnergy / 100)})` : 'rgba(255, 0, 0, 0.2)';

                canvasCtx.beginPath();
                canvasCtx.arc(palm.x, palm.y, 80, 0, 2 * Math.PI);
                canvasCtx.fillStyle = shieldColor;
                canvasCtx.fill();

                // Shield Energy Bar (Visual)
                canvasCtx.fillStyle = '#fff';
                canvasCtx.fillRect(palm.x - 40, palm.y + 90, 80, 5);
                canvasCtx.fillStyle = shieldActive ? '#00ffcc' : '#ff0000';
                canvasCtx.fillRect(palm.x - 40, palm.y + 90, 80 * (shieldEnergy / 100), 5);

                if (shieldActive) {
                    if (Math.random() < 0.05) playSound('push');

                    enemies.forEach(enemy => {
                        const dx = enemy.position.x - palm.x;
                        const dy = enemy.position.y - palm.y;
                        const dist = Math.sqrt(dx * dx + dy * dy);
                        if (dist < 150) {
                            const force = Vector.mult(Vector.normalise({ x: dx, y: dy }), 0.02 * enemy.mass);
                            Body.applyForce(enemy, enemy.position, force);
                        }
                    });
                }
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
        canvasCtx.fillStyle = enemy.render.fillStyle;
        canvasCtx.strokeStyle = '#fff';
        canvasCtx.lineWidth = 2;
        canvasCtx.fill();
        canvasCtx.stroke();
    });

    // Render Powerups
    powerups.forEach(p => {
        canvasCtx.beginPath();
        canvasCtx.arc(p.position.x, p.position.y, p.circleRadius, 0, 2 * Math.PI);
        canvasCtx.fillStyle = p.render.fillStyle;
        canvasCtx.fill();
        canvasCtx.strokeStyle = '#fff';
        canvasCtx.stroke();
    });

    // Render Drawn Lines
    drawnLines.forEach(line => {
        canvasCtx.beginPath();
        canvasCtx.arc(line.body.position.x, line.body.position.y, line.body.circleRadius, 0, 2 * Math.PI);
        canvasCtx.fillStyle = `rgba(255, 255, 0, ${line.life})`;
        canvasCtx.fill();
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
