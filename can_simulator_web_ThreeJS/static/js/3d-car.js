
import * as THREE from 'three';

// ─── Configuration ───────────────────────────────────────────────────────────
const SPEED_MAX      = 0.32;
const SPEED_ACCEL    = 0.007;
const SPEED_BRAKE    = 0.012;
const SPEED_FRICTION = 0.002;
const STEER_SPEED    = 0.08;
const STEER_RETURN   = 0.09;
const ROAD_LIMIT     = 3.5;
const POOL_LEN       = 65;
const LINE_SPACE     = 4;
const TREE_SPACE     = 8;
const LAMP_SPACE     = 12;

export class Car3D {
    constructor(scene, camera, rendererDomElement = null) {
        this.scene    = scene;
        this.camera   = camera;
        this.domEl    = rendererDomElement || (typeof document !== 'undefined' ? document.querySelector('canvas') : null);

        this.carGroup    = null;
        this.wheelMeshes = [];
        this.headlights  = [];

        // État de conduite
        this.carX    = 0;
        this.carY    = 0;
        this.carZ    = 0;
        this.carTilt = 0;
        this.steer   = 0;
        this.speed   = 0;
        this.targetSpeed = 0;
        this.targetSteer = 0;

        // Valeurs exposées
        this.currentSpeedKmh = 0;
        this.currentAngleDeg = 0;
        this.currentRpm      = 800;

        // ── Orbit caméra ─────────────────────────────────────────────────────
        this.orbit = {
            theta: 0, phi: 0.45, radius: 10,
            targetTheta: 0, targetPhi: 0.45, targetRadius: 10
        };
        this._isDragging = false;
        this._lastMX     = 0;
        this._lastMY     = 0;
        this._t0dist     = null;

        // Mode caméra : 0=ORBIT, 1=COCKPIT, 2=OVERHEAD, 3=CINEMATIC, 4=CHASE
        this.cameraMode = 0;
        this._CAM_MODES = ['ORBIT', 'COCKPIT', 'OVERHEAD', 'CINEMATIC', 'CHASE'];

        // Touches
        this._keys = { up: false, down: false, left: false, right: false };

        // Pools décor
        this._lines = [];
        this._trees = [];
        this._lamps = [];
        this.clouds = [];
        this.stars = null;

        // Tick interne pour animations
        this._tick = 0;

        this._buildScene();
        this._bindControls();
        this._createHUD();
        this._createCameraHUD();
    }

    // =========================================================================
    // CONSTRUCTION DE LA SCÈNE
    // =========================================================================
    _buildScene() {
        this._createAtmosphere();
        this._createLights();
        this._createGround();
        this._createPools();
        this._createCar();
        this._initCamera();
    }

    _createAtmosphere() {
        this.scene.background = new THREE.Color(0x05091a);
        this.scene.fog = new THREE.FogExp2(0x05091a, 0.007);

        // Étoiles
        const starGeo = new THREE.BufferGeometry();
        const starPos = new Float32Array(3000 * 3);
        for (let i = 0; i < 3000; i++) {
            starPos[i*3]   = (Math.random() - 0.5) * 600;
            starPos[i*3+1] = Math.random() * 120 + 10;
            starPos[i*3+2] = (Math.random() - 0.5) * 600;
        }
        starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
        this.stars = new THREE.Points(starGeo,
            new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.8 }));
        this.scene.add(this.stars);

        // Lune
        const moon = new THREE.Mesh(
            new THREE.SphereGeometry(3, 16, 16),
            new THREE.MeshStandardMaterial({ color: 0xdde8ff, emissive: 0x8899cc, emissiveIntensity: 0.3 })
        );
        moon.position.set(-80, 60, -150);
        this.scene.add(moon);
        const moonLight = new THREE.PointLight(0x8899dd, 0.8, 400);
        moonLight.position.copy(moon.position);
        this.scene.add(moonLight);

        // Nuages
        for (let i = 0; i < 10; i++) {
            const cg = new THREE.Group();
            const cm = new THREE.MeshStandardMaterial({
                color: 0xffffff, transparent: true, opacity: 0.25 + Math.random() * 0.2
            });
            [0.9, 0.65, 0.75, 0.55, 0.65].forEach((s, j) => {
                const p = new THREE.Mesh(new THREE.SphereGeometry(s, 7, 7), cm);
                p.position.set((j - 2) * 0.9, Math.sin(j) * 0.35, Math.cos(j) * 0.4);
                cg.add(p);
            });
            cg.position.set((Math.random() - 0.5) * 80, 14 + Math.random() * 10, (Math.random() - 0.5) * 200);
            this.scene.add(cg);
            this.clouds.push(cg);
        }
    }

    _createLights() {
        this.scene.add(new THREE.AmbientLight(0x1a2040, 1.2));

        this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.0);
        this.sunLight.position.set(15, 30, 20);
        this.sunLight.castShadow = true;
        this.sunLight.shadow.mapSize.width  = 2048;
        this.sunLight.shadow.mapSize.height = 2048;
        this.sunLight.shadow.camera.near    = 0.1;
        this.sunLight.shadow.camera.far     = 200;
        this.sunLight.shadow.camera.left    = -40;
        this.sunLight.shadow.camera.right   = 40;
        this.sunLight.shadow.camera.top     = 40;
        this.sunLight.shadow.camera.bottom  = -40;
        this.sunLight.shadow.bias           = -0.001;
        this.scene.add(this.sunLight);

        this.scene.add(new THREE.HemisphereLight(0x4466cc, 0x1a3a0a, 0.8));

        const fill = new THREE.PointLight(0x3355aa, 0.6, 50);
        fill.position.set(0, 10, 0);
        this.scene.add(fill);
    }

    _createGround() {
        // Herbe
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(600, 600),
            new THREE.MeshStandardMaterial({ color: 0x1a3d0a, roughness: 0.95 })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.25;
        ground.receiveShadow = true;
        this.scene.add(ground);

        // Route
        const road = new THREE.Mesh(
            new THREE.PlaneGeometry(9, 600),
            new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9, metalness: 0.05 })
        );
        road.rotation.x = -Math.PI / 2;
        road.position.y = -0.22;
        road.receiveShadow = true;
        this.scene.add(road);

        // Trottoirs et bordures
        [-4.8, -3.9, 3.9, 4.8].forEach((x, i) => {
            const w = (i === 0 || i === 3) ? 1.8 : 0.12;
            const s = new THREE.Mesh(
                new THREE.PlaneGeometry(w, 600),
                new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.95 })
            );
            s.rotation.x = -Math.PI / 2;
            s.position.set(x, -0.21, 0);
            this.scene.add(s);
        });
    }

    _createPools() {
        // Lignes de centre (tirets)
        const lineMat = new THREE.MeshStandardMaterial({ color: 0xffee88, emissive: 0x443300, emissiveIntensity: 0.2 });
        const lCount  = Math.ceil(POOL_LEN / LINE_SPACE) + 4;
        for (let i = 0; i < lCount; i++) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 2.0), lineMat);
            m.position.set(0, -0.195, i * LINE_SPACE);
            this.scene.add(m);
            this._lines.push(m);
        }

        // Arbres
        const tCount = Math.ceil(POOL_LEN / TREE_SPACE) + 6;
        for (let i = 0; i < tCount; i++) {
            const z = i * TREE_SPACE - 10;
            this._trees.push({ left: this._makeTree(-8.5, z), right: this._makeTree(8.5, z) });
        }

        // Lampadaires
        const lampCount = Math.ceil(POOL_LEN / LAMP_SPACE) + 6;
        for (let i = 0; i < lampCount; i++) {
            const z = i * LAMP_SPACE - 10;
            this._lamps.push({ left: this._makeLamp(-5.5, z), right: this._makeLamp(5.5, z) });
        }
    }

    _makeTree(x, z) {
        const g        = new THREE.Group();
        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a2a10, roughness: 0.95 });
        const fMat     = new THREE.MeshStandardMaterial({ color: 0x1a5c1a, roughness: 0.8 });

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.2, 7), trunkMat);
        trunk.position.y = 1.1;
        trunk.castShadow = true;
        g.add(trunk);

        [{ r: 1.0, h: 1.4, y: 2.2 }, { r: 0.75, h: 1.1, y: 3.2 }, { r: 0.5, h: 0.9, y: 4.0 }].forEach(p => {
            const f = new THREE.Mesh(new THREE.ConeGeometry(p.r, p.h, 8), fMat);
            f.position.y = p.y;
            f.castShadow = true;
            g.add(f);
        });
        g.position.set(x, 0, z);
        this.scene.add(g);
        return g;
    }

    _makeLamp(x, z) {
        const g       = new THREE.Group();
        const poleMat = new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.8, roughness: 0.3 });
        const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff5cc, emissive: 0xffcc44, emissiveIntensity: 1.5 });

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 4.5, 7), poleMat);
        pole.position.y = 2.25;
        pole.castShadow = true;
        g.add(pole);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 0.06), poleMat);
        arm.position.set(0.45, 4.35, 0);
        g.add(arm);

        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), lampMat);
        bulb.position.set(0.88, 4.3, 0);
        g.add(bulb);

        const pl = new THREE.PointLight(0xffcc66, 1.2, 14);
        pl.position.set(0.88, 4.2, 0);
        g.add(pl);

        g.position.set(x, 0, z);
        this.scene.add(g);
        return g;
    }

    _createCar() {
        this.carGroup = new THREE.Group();

        const bodyMat   = new THREE.MeshStandardMaterial({ color: 0xcc2200, metalness: 0.9,  roughness: 0.15 });
        const darkMat   = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.5,  roughness: 0.5  });
        const glassMat  = new THREE.MeshStandardMaterial({ color: 0x6688cc, metalness: 0.95, roughness: 0.05, transparent: true, opacity: 0.6 });
        const chromeMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.97, roughness: 0.05 });
        const lightFMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffcc, emissiveIntensity: 2.5 });
        const lightBMat = new THREE.MeshStandardMaterial({ color: 0xff1100, emissive: 0xff0000, emissiveIntensity: 2.0 });

        const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(x, y, z);
            m.rotation.set(rx, ry, rz);
            m.castShadow = true;
            m.receiveShadow = true;
            this.carGroup.add(m);
            return m;
        };

        // Carrosserie
        add(new THREE.BoxGeometry(1.40, 0.10, 2.60), darkMat,    0,    -0.10,  0);
        add(new THREE.BoxGeometry(1.36, 0.44, 2.30), bodyMat,    0,     0.22,  0);
        add(new THREE.BoxGeometry(1.18, 0.10, 0.80), bodyMat,    0,     0.44,  0.88);
        add(new THREE.BoxGeometry(1.18, 0.08, 0.58), bodyMat,    0,     0.44, -0.86);
        add(new THREE.BoxGeometry(1.08, 0.34, 1.20), bodyMat,    0,     0.58, -0.10);
        add(new THREE.BoxGeometry(0.98, 0.28, 0.08), glassMat,   0,     0.57,  0.50,  Math.PI / 11);
        add(new THREE.BoxGeometry(0.98, 0.26, 0.08), glassMat,   0,     0.55, -0.68, -Math.PI / 11);
        [-0.55, 0.55].forEach(x => add(new THREE.BoxGeometry(0.07, 0.24, 1.0), glassMat, x, 0.59, -0.10));
        add(new THREE.BoxGeometry(1.38, 0.16, 0.20), chromeMat,  0,     0.06,  1.22);
        add(new THREE.BoxGeometry(1.38, 0.16, 0.20), chromeMat,  0,     0.06, -1.22);
        add(new THREE.BoxGeometry(0.90, 0.18, 0.04),
            new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.6 }), 0, 0.16, 1.29);
        add(new THREE.BoxGeometry(0.90, 0.03, 0.95), chromeMat,  0,     0.77, -0.10);
        add(new THREE.BoxGeometry(0.22, 0.07, 0.10), darkMat,   -0.72,  0.50,  0.45);
        add(new THREE.BoxGeometry(0.22, 0.07, 0.10), darkMat,    0.72,  0.50,  0.45);
        add(new THREE.BoxGeometry(0.26, 0.13, 0.06), lightFMat, -0.50,  0.22,  1.19);
        add(new THREE.BoxGeometry(0.26, 0.13, 0.06), lightFMat,  0.50,  0.22,  1.19);
        add(new THREE.BoxGeometry(0.28, 0.14, 0.06), lightBMat, -0.50,  0.22, -1.19);
        add(new THREE.BoxGeometry(0.28, 0.14, 0.06), lightBMat,  0.50,  0.22, -1.19);
        add(new THREE.CylinderGeometry(0.04, 0.05, 0.30, 10), chromeMat,  0.40, -0.14, -1.22, 0, 0, Math.PI / 2);
        add(new THREE.CylinderGeometry(0.04, 0.05, 0.30, 10), chromeMat, -0.40, -0.14, -1.22, 0, 0, Math.PI / 2);

        // Phares SpotLight
        [[-0.50, 0.22, 1.35], [0.50, 0.22, 1.35]].forEach(([x, y, z]) => {
            const sl = new THREE.SpotLight(0xfff5cc, 3.5, 25, Math.PI / 6, 0.4, 1.5);
            sl.position.set(x, y, z);
            sl.target.position.set(x, y, z + 10);
            this.carGroup.add(sl);
            this.carGroup.add(sl.target);
            this.headlights.push(sl);
        });

        // Roues
        const tyreMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
        const rimMat  = new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.95, roughness: 0.1 });
        const discMat = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.8, roughness: 0.3 });

        [[-0.80, 0.82], [0.80, 0.82], [-0.80, -0.82], [0.80, -0.82]].forEach(([wx, wz]) => {
            const wg = new THREE.Group();
            wg.position.set(wx, 0.13, wz);
            wg.rotation.z = Math.PI / 2;

            const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.24, 28), tyreMat);
            tyre.castShadow = true;
            wg.add(tyre);
            wg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.26, 28), rimMat));
            wg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 20), discMat));

            for (let i = 0; i < 5; i++) {
                const sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.04), rimMat);
                const a  = (i / 5) * Math.PI * 2;
                sp.position.set(Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13);
                sp.rotation.y = a;
                wg.add(sp);
            }
            this.carGroup.add(wg);
            this.wheelMeshes.push(wg);
        });

        this.scene.add(this.carGroup);
    }

    _initCamera() {
        if (this.camera) {
            this.camera.position.set(0, 4, 10);
            this.camera.lookAt(0, 0.5, 0);
        }
    }

    // =========================================================================
    // HUD
    // =========================================================================
    _createHUD() {
        const old = document.getElementById('car-hud');
        if (old) old.remove();

        const hud = document.createElement('div');
        hud.id = 'car-hud';
        hud.style.cssText = `
            position: fixed; bottom: 20px; right: 20px;
            background: rgba(0,0,0,0.75);
            backdrop-filter: blur(8px);
            border: 1px solid rgba(0,212,255,0.25);
            border-radius: 12px;
            padding: 12px 18px;
            color: #fff;
            font-family: 'Courier New', monospace;
            font-size: 11px;
            min-width: 160px;
            z-index: 9999;
            pointer-events: none;
        `;
        hud.innerHTML = `
            <div style="text-align:center;font-size:9px;color:#00d4ff;margin-bottom:8px;letter-spacing:2px;">⚡ DASHBOARD</div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:3px;">
                <span style="font-size:10px;color:#888;">SPEED</span>
                <span id="hud-speed" style="font-size:28px;font-weight:bold;color:#00e5ff;">0</span>
                <span style="font-size:9px;color:#555;">km/h</span>
            </div>
            <div style="background:#111;height:3px;border-radius:2px;margin-bottom:8px;">
                <div id="hud-speed-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#00e5ff,#0088ff);border-radius:2px;"></div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:3px;">
                <span style="font-size:10px;color:#888;">RPM</span>
                <span id="hud-rpm" style="font-size:20px;font-weight:bold;color:#ffaa00;">800</span>
            </div>
            <div style="background:#111;height:3px;border-radius:2px;margin-bottom:8px;">
                <div id="hud-rpm-bar" style="height:100%;width:2%;background:linear-gradient(90deg,#ffaa00,#ff4400);border-radius:2px;"></div>
            </div>
            <div style="text-align:center;font-size:8px;color:#444;margin-top:4px;">↑↓←→ · C:cam · R:reset</div>
        `;
        document.body.appendChild(hud);

        this._hudSpeed    = document.getElementById('hud-speed');
        this._hudRpm      = document.getElementById('hud-rpm');
        this._hudSpeedBar = document.getElementById('hud-speed-bar');
        this._hudRpmBar   = document.getElementById('hud-rpm-bar');
    }

    _createCameraHUD() {
        const old = document.getElementById('camera-hud');
        if (old) old.remove();

        const hud = document.createElement('div');
        hud.id = 'camera-hud';
        hud.style.cssText = `
            position: fixed; bottom: 20px; left: 20px;
            background: rgba(0,0,0,0.6);
            border-left: 3px solid #00d4ff;
            border-radius: 0 8px 8px 0;
            padding: 8px 14px;
            font-family: monospace;
            font-size: 11px;
            color: #00d4ff;
            z-index: 9999;
            pointer-events: none;
        `;
        hud.innerHTML = `🎥 <span id="camera-mode-name">ORBIT</span>`;
        document.body.appendChild(hud);
        this._cameraModeSpan = document.getElementById('camera-mode-name');
    }

    _updateCameraHUD() {
        if (this._cameraModeSpan) {
            this._cameraModeSpan.textContent = this._CAM_MODES[this.cameraMode] || 'ORBIT';
        }
    }

    _updateHUD() {
        const sp  = Math.abs(this.speed);
        const kmh = Math.round(sp / SPEED_MAX * 220);
        const rpm = Math.round(800 + sp / SPEED_MAX * 7000);

        this.currentSpeedKmh = kmh;
        this.currentRpm      = rpm;
        this.currentAngleDeg = Math.round(this.steer * 35);

        if (this._hudSpeed)    this._hudSpeed.textContent    = kmh;
        if (this._hudRpm)      this._hudRpm.textContent      = rpm;
        if (this._hudSpeedBar) this._hudSpeedBar.style.width = (sp / SPEED_MAX * 100) + '%';
        if (this._hudRpmBar)   this._hudRpmBar.style.width   = ((rpm - 800) / 7000 * 100) + '%';
    }

    // =========================================================================
    // CONTRÔLES
    // =========================================================================
    _bindControls() {
        // Clavier
        window.addEventListener('keydown', (e) => {
            const key = e.key;
            if (key === 'ArrowUp' || key === 'w' || key === 'W') this._keys.up = true;
            if (key === 'ArrowDown' || key === 's' || key === 'S') this._keys.down = true;
            if (key === 'ArrowLeft' || key === 'a' || key === 'A') this._keys.left = true;
            if (key === 'ArrowRight' || key === 'd' || key === 'D') this._keys.right = true;
            if (key === 'c' || key === 'C') this.nextCameraMode();
            if (key === 'r' || key === 'R') this.resetPosition();
        });
        
        window.addEventListener('keyup', (e) => {
            const key = e.key;
            if (key === 'ArrowUp' || key === 'w' || key === 'W') this._keys.up = false;
            if (key === 'ArrowDown' || key === 's' || key === 'S') this._keys.down = false;
            if (key === 'ArrowLeft' || key === 'a' || key === 'A') this._keys.left = false;
            if (key === 'ArrowRight' || key === 'd' || key === 'D') this._keys.right = false;
        });

        // Souris – orbite (mode 0 uniquement)
        if (this.domEl) {
            this.domEl.addEventListener('mousedown', (e) => {
                this._isDragging = true;
                this._lastMX = e.clientX;
                this._lastMY = e.clientY;
            });
        }
        
        window.addEventListener('mouseup', () => { this._isDragging = false; });
        window.addEventListener('mousemove', (e) => {
            if (!this._isDragging || this.cameraMode !== 0) return;
            this.orbit.targetTheta -= (e.clientX - this._lastMX) * 0.008;
            this.orbit.targetPhi = Math.max(0.08, Math.min(
                Math.PI / 2 - 0.05,
                this.orbit.targetPhi + (e.clientY - this._lastMY) * 0.006
            ));
            this._lastMX = e.clientX;
            this._lastMY = e.clientY;
        });

        // Molette – zoom
        if (this.domEl) {
            this.domEl.addEventListener('wheel', (e) => {
                this.orbit.targetRadius = Math.max(3, Math.min(40, this.orbit.targetRadius + e.deltaY * 0.02));
                e.preventDefault();
            }, { passive: false });
        }
    }

    nextCameraMode() {
        this.cameraMode = (this.cameraMode + 1) % this._CAM_MODES.length;
        this._updateCameraHUD();
    }

    // =========================================================================
    // MISE À JOUR CAMÉRA
    // =========================================================================
    _updateCamera() {
        if (!this.camera) return;

        // Interpolation douce orbit
        const o = this.orbit;
        o.theta  += (o.targetTheta  - o.theta)  * 0.08;
        o.phi    += (o.targetPhi    - o.phi)    * 0.08;
        o.radius += (o.targetRadius - o.radius) * 0.08;

        const cp = this.carGroup.position;

        switch (this.cameraMode) {
            case 0: { // ORBIT – souris libre
                const cx = cp.x + o.radius * Math.sin(o.theta) * Math.cos(o.phi);
                const cy = o.radius * Math.sin(o.phi);
                const cz = cp.z + o.radius * Math.cos(o.theta) * Math.cos(o.phi);
                this.camera.position.set(cx, cy, cz);
                this.camera.lookAt(cp.x, cp.y + 0.5, cp.z);
                break;
            }
            case 1: { // COCKPIT
                const ry = this.carGroup.rotation.y;
                this.camera.position.set(
                    cp.x + Math.sin(ry) * 0.3,
                    cp.y + 1.1,
                    cp.z + Math.cos(ry) * 0.5
                );
                this.camera.lookAt(
                    cp.x + Math.sin(ry) * 6,
                    cp.y + 0.4,
                    cp.z + Math.cos(ry) * 6
                );
                break;
            }
            case 2: { // OVERHEAD
                this.camera.position.set(cp.x, cp.y + 16, cp.z);
                this.camera.lookAt(cp.x, 0, cp.z);
                break;
            }
            case 3: { // CINEMATIC
                const a = this._tick * 0.012;
                this.camera.position.set(
                    cp.x + Math.sin(a) * 14,
                    5 + Math.sin(a * 1.3) * 2,
                    cp.z + Math.cos(a) * 14
                );
                this.camera.lookAt(cp.x, 0.5, cp.z);
                break;
            }
            case 4: { // CHASE
                this.camera.position.x += (cp.x * 0.4 - this.camera.position.x) * 0.06;
                this.camera.position.y += (4.5 - this.camera.position.y) * 0.06;
                this.camera.position.z += (cp.z - 9 - this.camera.position.z) * 0.06;
                this.camera.lookAt(cp.x * 0.5, 0.6, cp.z + 2);
                break;
            }
        }
    }

    // =========================================================================
    // UPDATE – appelé à chaque frame
    // =========================================================================
    update(speedFromSimulator = null, angleFromSimulator = null) {
        this._tick++;

        // Input
        if (speedFromSimulator !== null && angleFromSimulator !== null) {
            this.targetSpeed = (speedFromSimulator / 220) * SPEED_MAX;
            this.targetSteer = angleFromSimulator / 35;
        } else {
            this.targetSpeed = this._keys.up ? SPEED_MAX : (this._keys.down ? -SPEED_MAX * 0.4 : 0);
            this.targetSteer = this._keys.left ? -1 : (this._keys.right ? 1 : 0);
        }

        // Physique vitesse
        if (this.targetSpeed > this.speed) {
            this.speed = Math.min(this.targetSpeed, this.speed + SPEED_ACCEL);
        } else {
            this.speed = Math.max(this.targetSpeed, this.speed - (this._keys.down ? SPEED_BRAKE : SPEED_FRICTION));
        }

        // Physique direction
        if (this.targetSteer > this.steer) {
            this.steer = Math.min(this.targetSteer, this.steer + STEER_SPEED);
        } else if (this.targetSteer < this.steer) {
            this.steer = Math.max(this.targetSteer, this.steer - STEER_SPEED);
        } else {
            this.steer += (0 - this.steer) * STEER_RETURN;
        }

        // Déplacement
        const lat = this.steer * this.speed * 2.0;
        this.carX = Math.max(-ROAD_LIMIT, Math.min(ROAD_LIMIT, this.carX + lat));
        this.carZ += this.speed;
        this.carTilt += (-lat * 28 - this.carTilt) * 0.14;

        // Appliquer à la voiture
        this.carGroup.position.set(this.carX, 0, this.carZ);
        this.carGroup.rotation.z = this.carTilt * 0.055;
        this.carGroup.rotation.y = -this.steer * 0.18;

        // Roues
        const sp = Math.abs(this.speed);
        this.wheelMeshes.forEach(w => { w.rotation.x += this.speed * 0.85; });
        if (this.wheelMeshes[0]) this.wheelMeshes[0].rotation.y = this.steer * 0.48;
        if (this.wheelMeshes[1]) this.wheelMeshes[1].rotation.y = this.steer * 0.48;

        // Phares
        this.headlights.forEach(l => { l.intensity = 2.5 + (sp / SPEED_MAX) * 2.0; });

        // Ombre soleil suit la voiture
        this.sunLight.position.set(this.carX + 15, 30, this.carZ + 20);
        this.sunLight.target.position.set(this.carX, 0, this.carZ);
        this.sunLight.target.updateMatrixWorld();

        // Scroll décor
        const scroll = sp * 1.1;

        const linePool = this._lines.length * LINE_SPACE;
        this._lines.forEach(l => {
            l.position.z -= scroll;
            if (l.position.z < this.carZ - 60) l.position.z += linePool;
        });

        const treePool = this._trees.length * TREE_SPACE;
        this._trees.forEach(t => {
            if (t.left) t.left.position.z -= scroll;
            if (t.right) t.right.position.z -= scroll;
            if (t.left && t.left.position.z < this.carZ - 60) {
                t.left.position.z += treePool;
                t.right.position.z += treePool;
            }
        });

        const lampPool = this._lamps.length * LAMP_SPACE;
        this._lamps.forEach(l => {
            if (l.left) l.left.position.z -= scroll;
            if (l.right) l.right.position.z -= scroll;
            if (l.left && l.left.position.z < this.carZ - 60) {
                l.left.position.z += lampPool;
                l.right.position.z += lampPool;
            }
        });

        // Atmosphère
        if (this.stars) this.stars.rotation.y += 0.0003;
        if (this.clouds) {
            this.clouds.forEach(c => {
                c.position.x += 0.02;
                if (c.position.x > 60) c.position.x = -60;
            });
        }

        // Caméra
        this._updateCamera();

        // HUD
        this._updateHUD();
    }

    // =========================================================================
    // RESET
    // =========================================================================
    resetPosition() {
        this.carX = 0;
        this.carZ = 0;
        this.carTilt = 0;
        this.steer = 0;
        this.speed = 0;
        this.targetSpeed = 0;
        this.targetSteer = 0;
        if (this.carGroup) {
            this.carGroup.position.set(0, 0, 0);
            this.carGroup.rotation.set(0, 0, 0);
        }
        this.orbit.targetTheta  = 0;
        this.orbit.targetPhi    = 0.45;
        this.orbit.targetRadius = 10;
    }
}

