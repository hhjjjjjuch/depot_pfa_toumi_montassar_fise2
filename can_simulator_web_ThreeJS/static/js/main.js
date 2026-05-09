import * as THREE from 'three';
import { Car3D } from './3d-car.js';
import { CANSimulator } from './can-simulator.js';
import { APIClient } from './api-client.js';

// ============================================
// CONFIGURATION
// ============================================
const FLASK_URL = '';
const API_BASE_URL = FLASK_URL ? `${FLASK_URL}/api` : '/api';

// ============================================
// INITIALISATION
// ============================================
let scene, camera, renderer, car3d;
let canSimulator, apiClient;
let animationId;
let apiReady = false;

// Éléments de la route pour effets visuels
let roadMesh = null;
let roadOriginalColor = null;
let roadEffectInterval = null;

// ============================================
// SYSTÈME D'ATTAQUE RÉALISTE
// ============================================
class RealisticAttackSystem {
    constructor(car3dRef) {
        this.car = car3dRef;
        this.active = false;
        this.type = null;
        this.intensity = 0;
        this.startTime = 0;
        this.duration = 3000; // 3 secondes
        
        // Effets réalistes
        this.wheelShake = { x: 0, z: 0 };
        this.suspensionCompression = 0;
        this.smokeParticles = [];
        this.sparks = [];
        this.tireMarks = [];
        this.roadDarkening = false;
        
        // Paramètres de perte de contrôle
        this.lossOfControl = {
            steeringJitter: 0,
            throttleJitter: 0,
            brakeJitter: 0,
            pullDirection: 0,
            oscillation: 0
        };
    }
    
    triggerAttack(type, position) {
        this.active = true;
        this.type = type;
        this.intensity = 1.0;
        this.startTime = Date.now();
        
        // Configuration des effets selon le type d'attaque
        switch(type) {
            case 'dos':
                this.lossOfControl = {
                    steeringJitter: 0.8,
                    throttleJitter: 0.6,
                    brakeJitter: 0.3,
                    pullDirection: (Math.random() - 0.5) * 2,
                    oscillation: 0
                };
                this.createSmokeCloud(position, 0x444444);
                this.darkenRoad(0.7, 0x330000);
                break;
                
            case 'fuzzing':
                this.lossOfControl = {
                    steeringJitter: 1.2,
                    throttleJitter: 0.8,
                    brakeJitter: 0.5,
                    pullDirection: (Math.random() - 0.5) * 3,
                    oscillation: 8
                };
                this.createSparks(position);
                this.createSmokeCloud(position, 0x666666);
                this.darkenRoad(0.9, 0x330033);
                break;
                
            case 'replay':
                this.lossOfControl = {
                    steeringJitter: 0.4,
                    throttleJitter: 0.2,
                    brakeJitter: 0.1,
                    pullDirection: 0,
                    oscillation: 3
                };
                this.createSmokeCloud(position, 0x888888);
                this.darkenRoad(0.5, 0x331900);
                break;
                
            case 'spoofing':
                this.lossOfControl = {
                    steeringJitter: 0.6,
                    throttleJitter: 0.9,
                    brakeJitter: 0.7,
                    pullDirection: (Math.random() - 0.5) * 1.5,
                    oscillation: 5
                };
                this.createFlames(position);
                this.createSmokeCloud(position, 0xff6600);
                this.darkenRoad(0.8, 0x003300);
                break;
        }
        
        // Appliquer les effets visuels immédiats
        this.applyVisualEffects();
        this.createShockwave(position);
        this.playAttackSound(type);
        
        // Afficher une alerte visuelle dans le HUD
        this.showHUDAlert(type);
    }
    
    darkenRoad(intensity, colorHex) {
        if (!roadMesh) return;
        
        this.roadDarkening = true;
        roadOriginalColor = roadMesh.material.color.clone();
        
        // Assombrir la route progressivement
        const targetColor = new THREE.Color(colorHex);
        roadMesh.material.color.lerp(targetColor, intensity);
        roadMesh.material.emissive = new THREE.Color(colorHex);
        roadMesh.material.emissiveIntensity = intensity * 0.3;
        
        // Ajouter un effet de fissures visuelles
        this.createRoadCracks();
        
        // Restaurer après l'attaque
        setTimeout(() => {
            if (roadMesh && roadOriginalColor) {
                roadMesh.material.color = roadOriginalColor;
                roadMesh.material.emissiveIntensity = 0;
                this.roadDarkening = false;
            }
        }, this.duration);
    }
    
    createRoadCracks() {
        if (!scene || !car3d || !car3d.carGroup) return;
        
        const pos = car3d.carGroup.position;
        const crackCount = 10 + Math.floor(Math.random() * 10);
        
        for (let i = 0; i < crackCount; i++) {
            const crackGeometry = new THREE.BoxGeometry(0.05, 0.01, 0.3 + Math.random() * 0.5);
            const crackMaterial = new THREE.MeshStandardMaterial({
                color: 0x000000,
                emissive: 0x220000,
                emissiveIntensity: 0.5
            });
            const crack = new THREE.Mesh(crackGeometry, crackMaterial);
            
            crack.position.copy(pos);
            crack.position.x += (Math.random() - 0.5) * 2;
            crack.position.z += (Math.random() - 0.5) * 3;
            crack.position.y = -0.19;
            crack.rotation.y = Math.random() * Math.PI * 2;
            
            scene.add(crack);
            
            crack.userData = {
                life: 2.0,
                decay: 0.02
            };
            
            // Faire disparaître après l'attaque
            setTimeout(() => scene.remove(crack), this.duration);
        }
    }
    
    createShockwave(position) {
        const ringGeometry = new THREE.RingGeometry(0.3, 1.2, 32);
        const ringMaterial = new THREE.MeshStandardMaterial({
            color: 0xff4400,
            emissive: 0xff2200,
            emissiveIntensity: 0.8,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide
        });
        
        const ring = new THREE.Mesh(ringGeometry, ringMaterial);
        ring.position.copy(position);
        ring.position.y = -0.15;
        ring.rotation.x = -Math.PI / 2;
        scene.add(ring);
        
        // Animer l'onde de choc
        let scale = 1;
        const animateShockwave = setInterval(() => {
            scale += 0.3;
            ring.scale.set(scale, scale, 1);
            ringMaterial.opacity = 0.9 - (scale / 10);
            
            if (scale > 8) {
                clearInterval(animateShockwave);
                scene.remove(ring);
            }
        }, 50);
    }
    
    showHUDAlert(type) {
        const alertDiv = document.createElement('div');
        alertDiv.className = 'attack-alert';
        alertDiv.innerHTML = `
            <div style="position: fixed; top: 20%; left: 50%; transform: translateX(-50%);
                        background: rgba(0,0,0,0.9); border-left: 4px solid #ff0000;
                        padding: 12px 24px; border-radius: 8px; z-index: 10000;
                        animation: fadeInOut 2s ease-in-out;">
                <span style="color: #ff4444; font-weight: bold;">⚠️ ${type.toUpperCase()} ATTACK DETECTED ⚠️</span>
                <div style="font-size: 12px; color: #aaa; margin-top: 4px;">Vehicle control compromised</div>
            </div>
        `;
        document.body.appendChild(alertDiv);
        setTimeout(() => alertDiv.remove(), 2000);
    }
    
    createSmokeCloud(position, color) {
        for (let i = 0; i < 40; i++) {
            const geometry = new THREE.SphereGeometry(0.08 + Math.random() * 0.15, 6, 6);
            const material = new THREE.MeshStandardMaterial({
                color: color,
                emissive: 0x222222,
                transparent: true,
                opacity: 0.7
            });
            const smoke = new THREE.Mesh(geometry, material);
            smoke.position.copy(position);
            smoke.position.x += (Math.random() - 0.5) * 1.5;
            smoke.position.y += Math.random() * 1;
            smoke.position.z += (Math.random() - 0.5) * 1.5;
            
            smoke.userData = {
                velocity: new THREE.Vector3(
                    (Math.random() - 0.5) * 0.3,
                    Math.random() * 0.4,
                    (Math.random() - 0.5) * 0.3
                ),
                life: 1.0,
                decay: 0.015 + Math.random() * 0.02,
                scale: 1
            };
            
            this.car.carGroup.parent.add(smoke);
            this.smokeParticles.push(smoke);
        }
    }
    
    createSparks(position) {
        for (let i = 0; i < 60; i++) {
            const geometry = new THREE.BufferGeometry();
            const vertices = new Float32Array([
                0, 0, 0,
                0.02, 0, 0
            ]);
            geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
            const material = new THREE.LineBasicMaterial({ color: 0xffaa00 });
            const spark = new THREE.Line(geometry, material);
            
            spark.position.copy(position);
            spark.position.x += (Math.random() - 0.5) * 2;
            spark.position.z += (Math.random() - 0.5) * 2;
            
            spark.userData = {
                velocity: new THREE.Vector3(
                    (Math.random() - 0.5) * 0.8,
                    Math.random() * 0.6,
                    (Math.random() - 0.5) * 0.8
                ),
                life: 0.5,
                decay: 0.02,
                rotation: Math.random() * Math.PI * 2
            };
            
            this.car.carGroup.parent.add(spark);
            this.sparks.push(spark);
        }
    }
    
    createFlames(position) {
        for (let i = 0; i < 30; i++) {
            const geometry = new THREE.ConeGeometry(0.08, 0.2, 6);
            const material = new THREE.MeshStandardMaterial({
                color: 0xff4400,
                emissive: 0xff2200,
                emissiveIntensity: 0.8
            });
            const flame = new THREE.Mesh(geometry, material);
            flame.position.copy(position);
            flame.position.x += (Math.random() - 0.5) * 1.2;
            flame.position.y += Math.random() * 0.5;
            flame.position.z += (Math.random() - 0.5) * 1.2;
            
            flame.userData = {
                velocity: new THREE.Vector3(
                    (Math.random() - 0.5) * 0.2,
                    Math.random() * 0.3,
                    (Math.random() - 0.5) * 0.2
                ),
                life: 0.8,
                decay: 0.025,
                flicker: 0
            };
            
            this.car.carGroup.parent.add(flame);
            this.smokeParticles.push(flame);
        }
    }
    
    applyVisualEffects() {
        if (!this.car || !this.car.carGroup) return;
        
        this.car.carGroup.children.forEach(child => {
            if (child.isMesh && child.material) {
                if (!child.userData.originalMaterial) {
                    child.userData.originalMaterial = child.material.clone();
                }
                
                switch(this.type) {
                    case 'dos':
                        child.material.color.setHex(0xcc3300);
                        child.material.emissive = new THREE.Color(0xff0000);
                        child.material.emissiveIntensity = 0.5;
                        break;
                    case 'fuzzing':
                        const hue = (Date.now() * 0.005) % 1;
                        child.material.color.setHSL(hue, 1, 0.5);
                        child.material.emissive = new THREE.Color(0xff00ff);
                        child.material.emissiveIntensity = 0.6;
                        break;
                    case 'replay':
                        child.material.color.setHex(0xff6600);
                        child.material.emissive = new THREE.Color(0xff4400);
                        child.material.emissiveIntensity = 0.4;
                        break;
                    case 'spoofing':
                        child.material.color.setHex(0x00ff44);
                        child.material.emissive = new THREE.Color(0x00ff00);
                        child.material.emissiveIntensity = 0.7;
                        break;
                }
            }
        });
        
        if (this.car.headlights) {
            this.car.headlights.forEach(light => {
                light.intensity = 8;
                light.color.setHex(0xff3300);
            });
        }
        
        // Caméra shake
        if (camera) {
            const originalPos = camera.position.clone();
            let shakeCount = 0;
            const shakeInterval = setInterval(() => {
                if (!this.active || shakeCount >= 20) {
                    clearInterval(shakeInterval);
                    return;
                }
                camera.position.x += (Math.random() - 0.5) * 0.1;
                camera.position.y += (Math.random() - 0.5) * 0.05;
                shakeCount++;
                setTimeout(() => {
                    if (!this.active) camera.position.copy(originalPos);
                }, 100);
            }, 50);
        }
    }
    
    playAttackSound(type) {
        if (typeof window !== 'undefined' && window.AudioContext) {
            try {
                const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                const oscillator = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                
                oscillator.connect(gain);
                gain.connect(audioCtx.destination);
                
                switch(type) {
                    case 'dos':
                        oscillator.frequency.value = 60;
                        gain.gain.value = 0.3;
                        oscillator.type = 'sawtooth';
                        break;
                    case 'fuzzing':
                        oscillator.frequency.value = 200;
                        gain.gain.value = 0.4;
                        oscillator.type = 'square';
                        break;
                    default:
                        oscillator.frequency.value = 100;
                        gain.gain.value = 0.2;
                        oscillator.type = 'triangle';
                }
                
                oscillator.start();
                gain.gain.exponentialRampToValueAtTime(0.00001, audioCtx.currentTime + 1);
                oscillator.stop(audioCtx.currentTime + 1);
            } catch(e) {
                console.log('Audio not supported');
            }
        }
    }
    
    updatePhysics(speed, angle) {
        if (!this.active) return { speed, angle };
        
        const elapsed = Date.now() - this.startTime;
        const progress = elapsed / this.duration;
        
        if (progress >= 1.0) {
            this.stop();
            return { speed, angle };
        }
        
        this.intensity = 1 - progress;
        
        let newAngle = angle;
        let newSpeed = speed;
        
        switch(this.type) {
            case 'dos':
                newAngle = angle + 
                    (Math.sin(Date.now() * 0.02) * 30 * this.intensity) +
                    (Math.random() - 0.5) * 40 * this.intensity;
                newSpeed = speed * (0.3 + Math.random() * 0.5 * this.intensity);
                break;
                
            case 'fuzzing':
                newAngle = angle + 
                    Math.sin(Date.now() * 0.05) * 50 * this.intensity +
                    Math.cos(Date.now() * 0.03) * 30 * this.intensity;
                newSpeed = speed * (0.2 + Math.sin(Date.now() * 0.04) * 0.8 * this.intensity);
                break;
                
            case 'replay':
                newAngle = angle + 
                    Math.sin(Date.now() * 0.015) * 25 * this.intensity;
                newSpeed = speed * (0.5 + Math.sin(Date.now() * 0.02) * 0.5 * this.intensity);
                break;
                
            case 'spoofing':
                const cycle = Math.sin(Date.now() * 0.01);
                newAngle = angle + 
                    Math.sin(Date.now() * 0.025) * 35 * this.intensity;
                newSpeed = speed * (0.8 + cycle * 0.6 * this.intensity);
                break;
        }
        
        newAngle = Math.max(-90, Math.min(90, newAngle));
        newSpeed = Math.max(0, Math.min(220, newSpeed));
        
        if (Math.abs(newAngle - angle) > 15) {
            this.createTireSmoke();
        }
        
        return { speed: newSpeed, angle: newAngle };
    }
    
    createTireSmoke() {
        if (!this.car || !this.car.carGroup) return;
        const pos = this.car.carGroup.position;
        
        for (let i = 0; i < 5; i++) {
            const geometry = new THREE.SphereGeometry(0.1, 4, 4);
            const material = new THREE.MeshStandardMaterial({
                color: 0x888888,
                transparent: true,
                opacity: 0.6
            });
            const smoke = new THREE.Mesh(geometry, material);
            smoke.position.copy(pos);
            smoke.position.x += (Math.random() - 0.5) * 1.2;
            smoke.position.z += (Math.random() - 0.5) * 1.2;
            
            smoke.userData = {
                life: 0.5,
                decay: 0.03
            };
            
            this.car.carGroup.parent.add(smoke);
            this.smokeParticles.push(smoke);
        }
    }
    
    updateEffects() {
        for (let i = this.smokeParticles.length - 1; i >= 0; i--) {
            const p = this.smokeParticles[i];
            p.userData.life -= p.userData.decay;
            
            if (p.userData.life <= 0) {
                this.car.carGroup.parent.remove(p);
                this.smokeParticles.splice(i, 1);
                continue;
            }
            
            if (p.userData.velocity) {
                p.position.x += p.userData.velocity.x;
                p.position.y += p.userData.velocity.y;
                p.position.z += p.userData.velocity.z;
            }
            
            const scale = 1 + (1 - p.userData.life) * 1.5;
            p.scale.set(scale, scale, scale);
            
            if (p.material) {
                p.material.opacity = p.userData.life * 0.6;
                if (p.material.emissiveIntensity) {
                    p.material.emissiveIntensity = p.userData.life * 0.5;
                }
            }
        }
        
        for (let i = this.sparks.length - 1; i >= 0; i--) {
            const s = this.sparks[i];
            s.userData.life -= s.userData.decay;
            
            if (s.userData.life <= 0) {
                this.car.carGroup.parent.remove(s);
                this.sparks.splice(i, 1);
                continue;
            }
            
            if (s.userData.velocity) {
                s.position.x += s.userData.velocity.x;
                s.position.y += s.userData.velocity.y;
                s.position.z += s.userData.velocity.z;
                s.userData.velocity.y -= 0.05;
            }
            
            if (s.material) {
                s.material.opacity = s.userData.life;
            }
        }
        
        if (this.active && this.car && this.car.carGroup) {
            const blink = Math.sin(Date.now() * 0.02) > 0;
            this.car.carGroup.children.forEach(child => {
                if (child.isMesh && child.material && child.userData.originalMaterial) {
                    if (blink) {
                        child.material.emissiveIntensity = this.intensity * 0.8;
                    } else {
                        child.material.emissiveIntensity = this.intensity * 0.2;
                    }
                    
                    if (this.type === 'fuzzing') {
                        const hue = (Date.now() * 0.01) % 1;
                        child.material.color.setHSL(hue, 1, 0.5);
                    }
                }
            });
            
            if (this.car.headlights) {
                this.car.headlights.forEach(light => {
                    light.intensity = 5 + Math.sin(Date.now() * 0.03) * 3;
                });
            }
        }
    }
    
    stop() {
        this.active = false;
        
        if (this.car && this.car.carGroup) {
            this.car.carGroup.children.forEach(child => {
                if (child.isMesh && child.userData.originalMaterial) {
                    child.material = child.userData.originalMaterial;
                    child.material.emissiveIntensity = 0;
                }
            });
            
            if (this.car.headlights) {
                this.car.headlights.forEach(light => {
                    light.intensity = 2.5;
                    light.color.setHex(0xfff5cc);
                });
            }
        }
        
        this.smokeParticles.forEach(p => {
            if (this.car && this.car.carGroup) {
                this.car.carGroup.parent.remove(p);
            }
        });
        this.smokeParticles = [];
        this.sparks = [];
        
        this.type = null;
        this.lossOfControl = {
            steeringJitter: 0,
            throttleJitter: 0,
            brakeJitter: 0,
            pullDirection: 0,
            oscillation: 0
        };
    }
}

let attackSystem;

// ============================================
// SCÈNE 3D
// ============================================
function init3D() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a1a2a);
    scene.fog = new THREE.FogExp2(0x0a1a2a, 0.005);
    
    const canvas = document.getElementById('canvas-3d');
    if (!canvas) {
        console.error('Canvas 3D not found');
        return;
    }
    
    const width = window.innerWidth - 320;
    const height = window.innerHeight - 250;
    
    camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 1000);
    camera.position.set(0, 4, 10);
    camera.lookAt(0, 0, 0);
    
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    
    car3d = new Car3D(scene, camera);
    attackSystem = new RealisticAttackSystem(car3d);
    
    // Récupérer la route pour les effets
    setTimeout(() => {
        if (scene) {
            roadMesh = scene.children.find(c => c.isMesh && c.material && 
                c.material.color && c.material.color.getHex() === 0x111111);
        }
    }, 100);
    
    if (loadingDiv) {
        loadingDiv.style.display = 'none';
    }
}

// ============================================
// ÉLÉMENTS DOM
// ============================================
function getElement(id) {
    const element = document.getElementById(id);
    if (!element) console.warn(`⚠️ Element not found: ${id}`);
    return element;
}

const speedSlider = getElement('speed-control');
const speedValue = getElement('speed-value');
const angleSlider = getElement('angle-control');
const angleValue = getElement('angle-value');
const rpmSlider = getElement('rpm-control');
const rpmValue = getElement('rpm-value');
const frameRateSpan = getElement('frame-rate');
const normalCountSpan = getElement('normal-count');
const attackCountSpan = getElement('attack-count');
const accuracySpan = getElement('accuracy');
const responseTimeSpan = getElement('response-time');
const canLogDiv = getElement('can-log');
const clearLogBtn = getElement('clear-log');
const startBtn = getElement('btn-start');
const stopBtn = getElement('btn-stop');
const attackBtns = document.querySelectorAll('.attack-btn');
const attackFreqSlider = getElement('attack-freq');
const freqValueSpan = getElement('freq-value');
const loadingDiv = getElement('loading');
const piStatusSpan = getElement('pi-status');
const modelStatusSpan = getElement('model-status');
const lastAlertSpan = getElement('last-alert');

let normalMessageCount = 0;
let lastLogTime = 0;
const MIN_LOG_INTERVAL = 1000;

// ============================================
// ANIMATION
// ============================================
function animate() {
    animationId = requestAnimationFrame(animate);
    
    if (car3d && canSimulator && canSimulator.isRunning && speedSlider && rpmSlider) {
        let speed = parseInt(speedSlider.value);
        let angle = angleSlider ? parseInt(angleSlider.value) : 0;
        
        if (attackSystem && attackSystem.active) {
            const result = attackSystem.updatePhysics(speed, angle);
            speed = result.speed;
            angle = result.angle;
            
            if (speedSlider) speedSlider.value = Math.floor(speed);
            if (speedValue) speedValue.textContent = Math.floor(speed);
            if (angleSlider) angleSlider.value = Math.floor(angle);
            if (angleValue) angleValue.textContent = Math.floor(angle);
        }
        
        car3d.update(speed, angle);
        updateGauges(speed, parseInt(rpmSlider.value));
        
        if (attackSystem) attackSystem.updateEffects();
    }
    
    if (renderer && scene && camera) {
        renderer.render(scene, camera);
    }
}

function updateGauges(speed, rpm) {
    const speedNeedle = document.getElementById('speed-needle');
    const rpmNeedle = document.getElementById('rpm-needle');
    const gaugeSpeed = document.getElementById('gauge-speed');
    const gaugeRpm = document.getElementById('gauge-rpm');
    
    if (speedNeedle) {
        const speedAngle = -90 + (speed / 180) * 180;
        speedNeedle.setAttribute('transform', `rotate(${speedAngle}, 100, 90)`);
        if (gaugeSpeed) gaugeSpeed.textContent = Math.floor(speed);
    }
    
    if (rpmNeedle) {
        const rpmAngle = -90 + (rpm / 7000) * 180;
        rpmNeedle.setAttribute('transform', `rotate(${rpmAngle}, 100, 90)`);
        if (gaugeRpm) gaugeRpm.textContent = rpm;
    }
}

// ============================================
// LOGS
// ============================================
function addLogEntry(message = null, prediction = null, isError = false, errorMsg = null, infoMsg = null) {
    if (!canLogDiv) return;
    
    const entry = document.createElement('div');
    const time = new Date().toLocaleTimeString();
    
    if (infoMsg) {
        entry.className = 'log-entry info';
        entry.innerHTML = `[${time}] ℹ️ ${infoMsg}`;
    }
    else if (isError) {
        entry.className = 'log-entry error';
        entry.innerHTML = `[${time}] ❌ ${errorMsg}`;
    } 
    else if (prediction && prediction.is_attack) {
        entry.className = 'log-entry attack';
        const canIdHex = message?.arbitration_id ? `0x${message.arbitration_id.toString(16).padStart(3, '0').toUpperCase()}` : '------';
        const dataHex = message?.data ? message.data.slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join(' ') : '--';
        entry.innerHTML = `[${time}] <strong>${canIdHex}</strong> | ${dataHex} | ⚠️ ${prediction.class.toUpperCase()} | conf: ${(prediction.confidence * 100).toFixed(1)}% | ${prediction.response_time?.toFixed(0)}ms`;
        
        if (lastAlertSpan) {
            lastAlertSpan.innerHTML = `🚨 ${prediction.class.toUpperCase()}`;
            lastAlertSpan.style.color = '#ff4444';
        }
        
        if (attackSystem && car3d && car3d.carGroup) {
            attackSystem.triggerAttack(prediction.class, car3d.carGroup.position);
        }
        
        const viewer3d = document.querySelector('.viewer-3d');
        if (viewer3d) {
            viewer3d.style.transition = 'background 0.1s';
            viewer3d.style.background = '#ff000020';
            setTimeout(() => viewer3d.style.background = '', 200);
        }
    } 
    else if (prediction && !prediction.is_attack) {
        const now = Date.now();
        normalMessageCount++;
        
        if (normalMessageCount % 10 === 0 || (now - lastLogTime) >= MIN_LOG_INTERVAL) {
            entry.className = 'log-entry normal';
            const canIdHex = message?.arbitration_id ? `0x${message.arbitration_id.toString(16).padStart(3, '0').toUpperCase()}` : '------';
            const dataHex = message?.data ? message.data.slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join(' ') : '--';
            entry.innerHTML = `[${time}] <strong>${canIdHex}</strong> | ${dataHex} | ✅ NORMAL | conf: ${(prediction.confidence * 100).toFixed(1)}%`;
            if (lastAlertSpan && normalMessageCount % 10 === 0) {
                lastAlertSpan.innerHTML = '✅ Normal';
                lastAlertSpan.style.color = '#00ff44';
            }
            lastLogTime = now;
        } else {
            return;
        }
    }
    else {
        entry.className = 'log-entry info';
        entry.innerHTML = `[${time}] 🔧 ${message}`;
    }
    
    canLogDiv.appendChild(entry);
    entry.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    
    while (canLogDiv.children.length > 150) {
        canLogDiv.removeChild(canLogDiv.firstChild);
    }
}

// ============================================
// COMMUNICATION API
// ============================================
async function handleCANMessage(message) {
    if (!apiReady) {
        addLogEntry(null, null, true, 'API not connected to Raspberry Pi');
        return;
    }
    
    const prediction = await apiClient.detectAnomaly(message);
    
    if (!prediction.success) {
        addLogEntry(null, null, true, `Flask/Pi error: ${prediction.error}`);
        if (piStatusSpan) {
            piStatusSpan.innerHTML = '🔴 Disconnected';
            piStatusSpan.style.color = '#ff4444';
        }
        apiReady = false;
        return;
    }
    
    if (piStatusSpan) {
        piStatusSpan.innerHTML = '🟢 Connected';
        piStatusSpan.style.color = '#00ff44';
    }
    
    addLogEntry(message, prediction);
    
    if (frameRateSpan && canSimulator) {
        frameRateSpan.textContent = canSimulator.getFrameRate();
    }
    if (responseTimeSpan) {
        responseTimeSpan.textContent = prediction.response_time?.toFixed(0) || '0';
    }
    
    if (Math.random() < 0.1) {
        const stats = await apiClient.getStats();
        if (stats) {
            if (normalCountSpan) normalCountSpan.textContent = stats.normal_predictions || 0;
            if (attackCountSpan) attackCountSpan.textContent = stats.attack_predictions || 0;
            if (accuracySpan) accuracySpan.textContent = apiClient.getAccuracy();
        }
    }
}

async function initAPIConnection() {
    addLogEntry(null, null, false, null, `Connecting to Flask server at ${API_BASE_URL}...`);
    
    apiClient = new APIClient(API_BASE_URL);
    const connected = await apiClient.checkHealth();
    
    if (!connected) {
        addLogEntry(null, null, true, `Cannot connect to Flask server`);
        addLogEntry(null, null, true, `Start Flask: python app.py`);
        if (piStatusSpan) {
            piStatusSpan.innerHTML = '🔴 Disconnected';
            piStatusSpan.style.color = '#ff4444';
        }
        if (modelStatusSpan) {
            modelStatusSpan.innerHTML = '❌ Flask not started';
        }
        return false;
    }
    
    await apiClient.loadClasses();
    await apiClient.loadStats();
    await apiClient.loadThreshold();
    
    const classes = apiClient.getClasses();
    const threshold = apiClient.getThreshold();
    const stats = apiClient.getStats();
    
    addLogEntry(null, null, false, null, `✅ Connected to Flask server`);
    addLogEntry(null, null, false, null, `📡 Raspberry Pi: ${apiClient.isConnected ? 'Connected' : 'Not available'}`);
    addLogEntry(null, null, false, null, `📚 Classes: ${classes.join(', ')}`);
    addLogEntry(null, null, false, null, `🎯 Threshold: ${threshold}`);
    
    if (piStatusSpan) {
        piStatusSpan.innerHTML = apiClient.isConnected ? '🟢 Connected' : '🟡 Pi unavailable';
        piStatusSpan.style.color = apiClient.isConnected ? '#00ff44' : '#ffaa00';
    }
    if (modelStatusSpan) {
        modelStatusSpan.innerHTML = `✅ ${classes.join(', ')}`;
    }
    if (normalCountSpan) {
        normalCountSpan.textContent = stats.normal_predictions || 0;
    }
    if (attackCountSpan) {
        attackCountSpan.textContent = stats.attack_predictions || 0;
    }
    if (accuracySpan) {
        accuracySpan.textContent = apiClient.getAccuracy();
    }
    
    return true;
}

// ============================================
// ÉVÉNEMENTS
// ============================================
function initEventListeners() {
    if (startBtn) {
        startBtn.addEventListener('click', () => {
            if (!apiReady) {
                addLogEntry(null, null, true, 'API not ready. Check Flask connection.');
                return;
            }
            if (canSimulator) {
                canSimulator.start();
                addLogEntry(null, null, false, null, '▶️ Simulation started');
            }
        });
    }
    
    if (stopBtn) {
        stopBtn.addEventListener('click', () => {
            if (canSimulator) {
                canSimulator.stop();
                addLogEntry(null, null, false, null, '⏹️ Simulation stopped');
            }
        });
    }
    
    if (speedSlider && speedValue) {
        speedSlider.addEventListener('input', (e) => {
            if (!attackSystem || !attackSystem.active) {
                speedValue.textContent = e.target.value;
                if (canSimulator) {
                    const angle = angleSlider ? parseInt(angleSlider.value) : 0;
                    const rpm = rpmSlider ? parseInt(rpmSlider.value) : 2000;
                    canSimulator.updateVehicleState(parseInt(e.target.value), angle, rpm);
                }
            }
        });
    }
    
    if (angleSlider && angleValue) {
        angleSlider.addEventListener('input', (e) => {
            if (!attackSystem || !attackSystem.active) {
                angleValue.textContent = e.target.value;
                if (canSimulator) {
                    const speed = speedSlider ? parseInt(speedSlider.value) : 60;
                    const rpm = rpmSlider ? parseInt(rpmSlider.value) : 2000;
                    canSimulator.updateVehicleState(speed, parseInt(e.target.value), rpm);
                }
            }
        });
    }
    
    if (rpmSlider && rpmValue) {
        rpmSlider.addEventListener('input', (e) => {
            rpmValue.textContent = e.target.value;
            if (canSimulator) {
                const speed = speedSlider ? parseInt(speedSlider.value) : 60;
                const angle = angleSlider ? parseInt(angleSlider.value) : 0;
                canSimulator.updateVehicleState(speed, angle, parseInt(e.target.value));
            }
        });
    }
    
    attackBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (!apiReady) {
                addLogEntry(null, null, true, 'API not ready.');
                return;
            }
            const attackType = btn.dataset.attack;
            if (canSimulator) {
                canSimulator.setAttackMode(attackType);
                addLogEntry(null, null, false, null, `⚠️ ${attackType.toUpperCase()} attack sent to simulator`);
            }
            
            btn.style.transform = 'scale(0.95)';
            setTimeout(() => btn.style.transform = '', 200);
            
            if (attackSystem && car3d && car3d.carGroup) {
                attackSystem.triggerAttack(attackType, car3d.carGroup.position);
            }
            
            setTimeout(() => {
                if (canSimulator && canSimulator.attackMode === attackType) {
                    canSimulator.setAttackMode(null);
                }
            }, 3000);
        });
    });
    
    if (attackFreqSlider && freqValueSpan) {
        attackFreqSlider.addEventListener('input', (e) => {
            freqValueSpan.textContent = e.target.value;
            if (canSimulator) {
                canSimulator.setAttackFrequency(parseInt(e.target.value));
            }
        });
    }
    
    if (clearLogBtn && canLogDiv) {
        clearLogBtn.addEventListener('click', () => {
            canLogDiv.innerHTML = '<div class="log-entry info">📝 Log cleared</div>';
            normalMessageCount = 0;
        });
    }
}

function startPeriodicTasks() {
    setInterval(async () => {
        if (apiClient) {
            const isConnected = await apiClient.checkHealth();
            if (isConnected !== apiReady) {
                apiReady = isConnected;
                if (apiReady) {
                    addLogEntry(null, null, false, null, '🔄 Reconnected to Flask server');
                    await apiClient.loadClasses();
                    await apiClient.loadStats();
                    if (modelStatusSpan) {
                        modelStatusSpan.innerHTML = `✅ ${apiClient.getClasses().join(', ')}`;
                    }
                    if (piStatusSpan) {
                        piStatusSpan.innerHTML = apiClient.isConnected ? '🟢 Connected' : '🟡 Pi unavailable';
                    }
                } else {
                    if (piStatusSpan) piStatusSpan.innerHTML = '🔴 Disconnected';
                    if (modelStatusSpan) modelStatusSpan.innerHTML = '❌ Not loaded';
                }
            }
        }
    }, 10000);
    
    setInterval(async () => {
        if (apiReady && apiClient) {
            const stats = await apiClient.getStats();
            if (stats) {
                if (normalCountSpan) normalCountSpan.textContent = stats.normal_predictions || 0;
                if (attackCountSpan) attackCountSpan.textContent = stats.attack_predictions || 0;
                if (accuracySpan) accuracySpan.textContent = apiClient.getAccuracy();
            }
        }
    }, 5000);
}

// Ajouter les styles CSS pour les animations
function addStyles() {
    const style = document.createElement('style');
    style.textContent = `
        @keyframes fadeInOut {
            0% { opacity: 0; transform: translateX(-50%) scale(0.8); }
            15% { opacity: 1; transform: translateX(-50%) scale(1.1); }
            30% { opacity: 1; transform: translateX(-50%) scale(1); }
            85% { opacity: 1; }
            100% { opacity: 0; transform: translateX(-50%) scale(0.9); }
        }
        
        .attack-alert {
            pointer-events: none;
            font-family: 'Courier New', monospace;
            text-transform: uppercase;
            letter-spacing: 2px;
            z-index: 10000;
        }
        
        .log-entry.attack {
            animation: pulse 0.5s ease-in-out;
        }
        
        @keyframes pulse {
            0%, 100% { background: rgba(255,0,0,0.1); }
            50% { background: rgba(255,0,0,0.3); }
        }
    `;
    document.head.appendChild(style);
}

async function init() {
    addStyles();
    init3D();
    
    apiReady = await initAPIConnection();
    canSimulator = new CANSimulator(handleCANMessage);
    initEventListeners();
    startPeriodicTasks();
    
    if (speedSlider) {
        speedSlider.dispatchEvent(new Event('input'));
    }
    
    if (apiReady) {
        setTimeout(() => {
            if (canSimulator) {
                canSimulator.start();
                addLogEntry(null, null, false, null, '🚗 Simulation auto-started');
            }
        }, 1000);
    } else {
        addLogEntry(null, null, true, '⚠️ Degraded mode: waiting for Flask server...');
        addLogEntry(null, null, true, 'Start Flask: python app.py');
    }
    
    window.addEventListener('resize', () => {
        const width = window.innerWidth - 320;
        const height = window.innerHeight - 250;
        if (camera) {
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        }
        if (renderer) {
            renderer.setSize(width, height);
        }
    });
    
    animate();
    
    setTimeout(() => {
        if (loadingDiv) loadingDiv.style.display = 'none';
    }, 2000);
}

init();