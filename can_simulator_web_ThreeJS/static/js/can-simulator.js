export class CANSimulator {
    constructor(onMessageCallback, onVisualEffectCallback = null) {
        this.onMessage = onMessageCallback;
        this.onVisualEffect = onVisualEffectCallback; // Callback pour les effets visuels
        this.isRunning = false;
        this.interval = null;
        this.frameRate = 1300; // 1 trames/seconde pour plus de réalisme
        this.attackMode = null;
        this.attackIntensity = 0;
        this.attackDuration = 0;
        this.attackStartTime = 0;
        this.attackFrequency = 2;
        this.lastAttackTime = 0;
        this.messageId = 0;
        this.lastMessage = null;
        this.lastUpdateTime = 0;
        
        // Statistiques d'attaque
        this.attackStats = {
            dos: { count: 0, lastEffect: 0 },
            fuzzing: { count: 0, lastEffect: 0 },
            replay: { count: 0, lastEffect: 0 },
            spoofing: { count: 0, lastEffect: 0 }
        };
        
        // État du véhicule en temps réel
        this.vehicleState = {
            speed: 60,
            angle: 0,
            rpm: 2000,
            brake: 0,
            throttle: 0.5,
            engineTemp: 85,
            fuelLevel: 75
        };
        
        // CAN IDs
        this.canIds = {
            SPEED: 0x100,
            RPM: 0x101,
            STEERING: 0x102,
            BRAKE: 0x103,
            THROTTLE: 0x104,
            TEMP: 0x105,
            FUEL: 0x106,
            DOOR: 0x107,
            ENGINE: 0x108,
            TRANSMISSION: 0x109
        };
        
        // Pattern d'attaque pour replay
        this.attackPatterns = {
            dos: this.generateDoSPattern(),
            fuzzing: this.generateFuzzingPattern(),
            replay: this.generateReplayPattern(),
            spoofing: this.generateSpoofingPattern()
        };
        
        this.patternIndex = 0;
    }
    
    // Générer des patterns d'attaque réalistes
    generateDoSPattern() {
        const pattern = [];
        for (let i = 0; i < 20; i++) {
            pattern.push({
                arbitration_id: 0x000,
                data: [0, 0, 0, 0, 0, 0, 0, 0],
                priority: Math.random()
            });
        }
        return pattern;
    }
    
    generateFuzzingPattern() {
        const pattern = [];
        const canIds = Object.values(this.canIds);
        for (let i = 0; i < 30; i++) {
            const data = [];
            for (let j = 0; j < 8; j++) {
                // Données aléatoires mais plausibles
                data.push(Math.floor(Math.random() * 256));
            }
            pattern.push({
                arbitration_id: canIds[Math.floor(Math.random() * canIds.length)],
                data: data,
                corruption: Math.random()
            });
        }
        return pattern;
    }
    
    generateReplayPattern() {
        // Pattern de messages normaux enregistrés
        return [
            { arbitration_id: 0x100, data: [0, 60, 0, 0, 0, 0, 0, 0] },
            { arbitration_id: 0x101, data: [7, 208, 0, 0, 0, 0, 0, 0] }, // 2000 RPM
            { arbitration_id: 0x102, data: [35, 0, 0, 0, 0, 0, 0, 0] },   // 0° steering
            { arbitration_id: 0x104, data: [128, 0, 0, 0, 0, 0, 0, 0] },   // 50% throttle
            { arbitration_id: 0x100, data: [0, 65, 0, 0, 0, 0, 0, 0] },
            { arbitration_id: 0x101, data: [8, 160, 0, 0, 0, 0, 0, 0] },   // 2200 RPM
            { arbitration_id: 0x102, data: [40, 0, 0, 0, 0, 0, 0, 0] },    // 5° steering
        ];
    }
    
    generateSpoofingPattern() {
        const pattern = [];
        // Simuler un ECU frauduleux qui envoie de fausses données
        for (let i = 0; i < 15; i++) {
            pattern.push({
                arbitration_id: 0x200, // ID ECU critique
                data: [
                    0xFF, 0xFF, // Vitesse maximale
                    0xFF, 0xFF, // RPM max
                    0x7F,       // Angle max
                    0xFF,       // Plein frein
                    0xFF, 0xFF  // Surchauffe
                ],
                fakeValue: Math.random() > 0.5
            });
        }
        return pattern;
    }
    
    start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this.interval = setInterval(() => this.generateMessage(), this.frameRate);
        console.log('🚗 CAN Simulator started');
    }
    
    stop() {
        this.isRunning = false;
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }
        this.attackMode = null;
        this.attackIntensity = 0;
        console.log('⏹️ CAN Simulator stopped');
    }
    
    setAttackMode(mode, duration = 3000) {
        if (!mode) {
            this.attackMode = null;
            this.attackIntensity = 0;
            return;
        }
        
        this.attackMode = mode;
        this.attackStartTime = Date.now();
        this.attackDuration = duration;
        this.attackIntensity = 1.0;
        this.attackStats[mode].count++;
        this.attackStats[mode].lastEffect = Date.now();
        
        console.log(`⚠️ ATTACK MODE: ${mode.toUpperCase()} activated for ${duration}ms`);
        
        // Déclencher l'effet visuel immédiat
        if (this.onVisualEffect) {
            this.onVisualEffect({
                type: mode,
                intensity: 1.0,
                duration: duration,
                message: `${mode.toUpperCase()} attack detected!`
            });
        }
    }
    
    setAttackFrequency(freq) {
        this.attackFrequency = Math.min(20, Math.max(0.5, freq));
    }
    
    getFrameRate() {
        return Math.round(1000 / this.frameRate);
    }
    
    setFrameRate(ms) {
        this.frameRate = Math.max(50, Math.min(500, ms));
        if (this.isRunning) {
            this.stop();
            this.start();
        }
    }
    
    updateVehicleState(speed, angle, rpm) {
        this.vehicleState = {
            ...this.vehicleState,
            speed: Math.max(0, Math.min(220, speed)),
            angle: Math.max(-45, Math.min(45, angle)),
            rpm: Math.max(0, Math.min(8000, rpm))
        };
        
        // Mise à jour périodique (toutes les 200ms)
        const now = Date.now();
        if (now - this.lastUpdateTime < 200) return;
        this.lastUpdateTime = now;
        
        // Envoyer les messages CAN normaux
        this.sendNormalStateMessages();
    }
    
    sendNormalStateMessages() {
        const messages = [
            {
                arbitration_id: this.canIds.SPEED,
                data: this.encodeSpeed(this.vehicleState.speed),
                priority: 1
            },
            {
                arbitration_id: this.canIds.RPM,
                data: this.encodeRPM(this.vehicleState.rpm),
                priority: 1
            },
            {
                arbitration_id: this.canIds.STEERING,
                data: this.encodeSteering(this.vehicleState.angle),
                priority: 1
            },
            {
                arbitration_id: this.canIds.THROTTLE,
                data: this.encodeThrottle(this.vehicleState.throttle),
                priority: 2
            },
            {
                arbitration_id: this.canIds.TEMP,
                data: this.encodeTemp(this.vehicleState.engineTemp),
                priority: 3
            }
        ];
        
        messages.forEach(msg => {
            this.messageId++;
            if (this.onMessage) {
                this.onMessage({
                    id: this.messageId,
                    timestamp: Date.now(),
                    arbitration_id: msg.arbitration_id,
                    data: msg.data,
                    attack_type: null,
                    is_attack: false
                });
            }
        });
    }
    
    encodeSpeed(speed) {
        const speed16 = Math.floor(speed * 1.0); // km/h
        return [(speed16 >> 8) & 0xFF, speed16 & 0xFF, 0, 0, 0, 0, 0, 0];
    }
    
    encodeRPM(rpm) {
        return [(rpm >> 8) & 0xFF, rpm & 0xFF, 0, 0, 0, 0, 0, 0];
    }
    
    encodeSteering(angle) {
        const encodedAngle = Math.floor((angle + 45) * (255 / 90));
        return [encodedAngle & 0xFF, 0, 0, 0, 0, 0, 0, 0];
    }
    
    encodeThrottle(throttle) {
        return [Math.floor(throttle * 255), 0, 0, 0, 0, 0, 0, 0];
    }
    
    encodeTemp(temp) {
        return [Math.floor(temp), 0, 0, 0, 0, 0, 0, 0];
    }
    
    generateMessage() {
        if (!this.isRunning) return;
        
        const now = Date.now();
        
        // Gérer l'intensité de l'attaque (décroissance)
        if (this.attackMode && this.attackStartTime) {
            const elapsed = now - this.attackStartTime;
            if (elapsed >= this.attackDuration) {
                this.attackMode = null;
                this.attackIntensity = 0;
                console.log('✅ Attack mode ended');
                if (this.onVisualEffect) {
                    this.onVisualEffect({
                        type: 'end',
                        intensity: 0,
                        message: 'Attack ended,恢复正常'
                    });
                }
            } else {
                this.attackIntensity = 1 - (elapsed / this.attackDuration);
            }
        }
        
        // Décider si on envoie une attaque
        const shouldAttack = this.attackMode && 
            (now - this.lastAttackTime) > (1000 / this.attackFrequency);
        
        let message;
        
        if (shouldAttack && this.attackMode) {
            message = this.generateAdvancedAttackMessage();
            this.lastAttackTime = now;
            
            // Effet visuel pendant l'attaque
            if (this.onVisualEffect && Math.random() < 0.3) {
                this.onVisualEffect({
                    type: this.attackMode,
                    intensity: this.attackIntensity,
                    subType: this.getRandomSubEffect(),
                    message: `${this.attackMode.toUpperCase()} attack in progress (${Math.floor(this.attackIntensity * 100)}% intensity)`
                });
            }
        } else {
            message = this.generateRealisticNormalMessage();
        }
        
        this.messageId++;
        if (this.onMessage) {
            this.onMessage(message);
        }
    }
    
    getRandomSubEffect() {
        const effects = ['spike', 'flood', 'corruption', 'injection', 'overflow'];
        return effects[Math.floor(Math.random() * effects.length)];
    }
    
    generateRealisticNormalMessage() {
        // Sélectionner un CAN ID avec probabilité réaliste
        const rand = Math.random();
        let canId;
        
        if (rand < 0.3) canId = this.canIds.SPEED;
        else if (rand < 0.5) canId = this.canIds.RPM;
        else if (rand < 0.65) canId = this.canIds.STEERING;
        else if (rand < 0.75) canId = this.canIds.THROTTLE;
        else if (rand < 0.85) canId = this.canIds.TEMP;
        else canId = this.canIds.FUEL;
        
        const data = this.generateRealisticData(canId);
        
        return {
            id: this.messageId,
            timestamp: Date.now(),
            arbitration_id: canId,
            data: data,
            attack_type: null,
            is_attack: false,
            dlc: 8
        };
    }
    
    generateRealisticData(canId) {
        const data = [0, 0, 0, 0, 0, 0, 0, 0];
        
        switch(canId) {
            case this.canIds.SPEED:
                const speed = this.vehicleState.speed + (Math.random() - 0.5) * 2;
                const speedVal = Math.max(0, Math.min(220, speed));
                data[0] = Math.floor(speedVal) >> 8;
                data[1] = Math.floor(speedVal) & 0xFF;
                break;
                
            case this.canIds.RPM:
                const rpm = this.vehicleState.rpm + (Math.random() - 0.5) * 100;
                const rpmVal = Math.max(0, Math.min(8000, rpm));
                data[0] = Math.floor(rpmVal) >> 8;
                data[1] = Math.floor(rpmVal) & 0xFF;
                break;
                
            case this.canIds.STEERING:
                const angle = this.vehicleState.angle + (Math.random() - 0.5) * 2;
                const angleVal = Math.max(-45, Math.min(45, angle));
                data[0] = Math.floor((angleVal + 45) * (255 / 90));
                break;
                
            case this.canIds.THROTTLE:
                data[0] = Math.floor(this.vehicleState.throttle * 255);
                break;
                
            case this.canIds.TEMP:
                const temp = this.vehicleState.engineTemp + (Math.random() - 0.5) * 2;
                data[0] = Math.max(0, Math.min(150, temp));
                break;
                
            case this.canIds.FUEL:
                const fuel = this.vehicleState.fuelLevel + (Math.random() - 0.5);
                data[0] = Math.max(0, Math.min(100, fuel));
                break;
                
            default:
                for (let i = 0; i < 8; i++) {
                    data[i] = Math.floor(Math.random() * 256);
                }
        }
        
        return data;
    }
    
    generateAdvancedAttackMessage() {
        if (!this.attackMode) return this.generateRealisticNormalMessage();
        
        const pattern = this.attackPatterns[this.attackMode];
        let message;
        
        switch(this.attackMode) {
            case 'dos':
                message = this.generateDoSAttack();
                break;
                
            case 'fuzzing':
                message = this.generateFuzzingAttack();
                break;
                
            case 'replay':
                message = this.generateReplayAttack();
                break;
                
            case 'spoofing':
                message = this.generateSpoofingAttack();
                break;
                
            default:
                message = this.generateRealisticNormalMessage();
        }
        
        message.is_attack = true;
        message.attack_type = this.attackMode;
        message.attack_intensity = this.attackIntensity;
        this.lastMessage = message;
        
        return message;
    }
    
    generateDoSAttack() {
        // DoS réaliste: flood de messages avec le même ID
        const message = this.generateRealisticNormalMessage();
        
        // Overwhelm le bus avec des messages prioritaires
        if (Math.random() < 0.7) {
            message.arbitration_id = 0x000; // ID prioritaire
            message.data = [0, 0, 0, 0, 0, 0, 0, 0];
        } else {
            // Mélanger avec des IDs normaux mais données corrompues
            message.data = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
        }
        
        return message;
    }
    
    generateFuzzingAttack() {
        const message = this.generateRealisticNormalMessage();
        
        // Corrompre les données de façon réaliste
        const corruptionType = Math.floor(Math.random() * 4);
        
        switch(corruptionType) {
            case 0: // Inversion de bits
                for (let i = 0; i < 8; i++) {
                    message.data[i] = ~message.data[i] & 0xFF;
                }
                break;
            case 1: // Valeurs extrêmes
                for (let i = 0; i < 8; i++) {
                    message.data[i] = Math.random() < 0.5 ? 0x00 : 0xFF;
                }
                break;
            case 2: // Corruption progressive
                for (let i = 0; i < 8; i++) {
                    message.data[i] = (message.data[i] + Math.floor(Math.random() * 50)) & 0xFF;
                }
                break;
            case 3: // Pattern aléatoire
                for (let i = 0; i < 8; i++) {
                    message.data[i] = Math.floor(Math.random() * 256);
                }
                break;
        }
        
        return message;
    }
    
    generateReplayAttack() {
        const pattern = this.attackPatterns.replay;
        const msg = pattern[this.patternIndex % pattern.length];
        this.patternIndex++;
        
        return {
            id: this.messageId,
            timestamp: Date.now(),
            arbitration_id: msg.arbitration_id,
            data: [...msg.data],
            attack_type: 'Replay',
            is_attack: true,
            replay_count: Math.floor(this.patternIndex / pattern.length)
        };
    }
    
    generateSpoofingAttack() {
        const message = this.generateRealisticNormalMessage();
        
        // Usurper un ECU critique
        const spoofTypes = ['ECU', 'ABS', 'AIRBAG', 'ENGINE'];
        const spoofType = spoofTypes[Math.floor(Math.random() * spoofTypes.length)];
        
        switch(spoofType) {
            case 'ECU':
                message.arbitration_id = 0x200;
                message.data = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
                break;
            case 'ABS':
                message.arbitration_id = 0x210;
                message.data = [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
                break;
            case 'AIRBAG':
                message.arbitration_id = 0x220;
                message.data = [0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
                break;
            case 'ENGINE':
                message.arbitration_id = 0x230;
                message.data = [0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
                break;
        }
        
        message.spoofed_ecu = spoofType;
        
        return message;
    }
    
    // Méthode pour créer un effet visuel sur la route
    createRoadEffect(effectType, intensity) {
        if (this.onVisualEffect) {
            this.onVisualEffect({
                type: 'road_' + effectType,
                intensity: intensity,
                timestamp: Date.now()
            });
        }
    }
    
    // Récupérer les statistiques d'attaque
    getAttackStats() {
        return this.attackStats;
    }
    
    // Réinitialiser les statistiques
    resetStats() {
        Object.keys(this.attackStats).forEach(key => {
            this.attackStats[key].count = 0;
        });
    }
}