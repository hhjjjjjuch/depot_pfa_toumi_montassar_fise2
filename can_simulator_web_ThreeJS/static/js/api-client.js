

export class APIClient {
    constructor(flaskBaseUrl = null) {
        // Flask proxy URL (ex: http://localhost:5001 ou '/api')
        this.baseUrl = flaskBaseUrl || '/api';
        this.isConnected = false;
        this.lastError = null;
        
        // Configuration du modèle (récupérée du Pi via Flask)
        this.classes = [];
        this.alertThreshold = 0.90;
        this.modelLoaded = false;
        
        // Statistiques (uniquement du Pi)
        this.stats = {
            total_predictions: 0,
            normal_predictions: 0,
            attack_predictions: 0,
            alerts: 0
        };
        
        // Initialiser la connexion
        this.initialize();
    }
    
    // Initialisation: récupère TOUTES les configs du Pi via Flask
    async initialize() {
        await this.checkHealth();
        if (this.isConnected) {
            await this.loadClasses();
            await this.loadStats();
            await this.loadThreshold();
        }
    }
    
    // Vérifier la santé du service (via Flask proxy)
    async checkHealth() {
        try {
            console.log(`🔍 Vérification API via Flask sur ${this.baseUrl}/health...`);
            const response = await fetch(`${this.baseUrl}/health`, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(5000)
            });
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            
            const data = await response.json();
            // Le proxy Flask renvoie les données du Pi
            this.isConnected = data.status === 'healthy' || data.model_loaded === true;
            this.modelLoaded = data.model_loaded === true;
            
            console.log(`📡 Raspberry Pi (via Flask): ${this.isConnected ? '✅ CONNECTÉ' : '❌ NON DISPONIBLE'}`);
            if (this.isConnected) {
                console.log(`   Modèle chargé: ${this.modelLoaded}`);
            }
            return this.isConnected;
        } catch (error) {
            console.error('❌ API inaccessible:', error.message);
            this.isConnected = false;
            this.lastError = error.message;
            return false;
        }
    }
    
    // Récupérer les classes du modèle DEPUIS LE Pi (via Flask)
    async loadClasses() {
        if (!this.isConnected) return [];
        
        try {
            const response = await fetch(`${this.baseUrl}/classes`, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(3000)
            });
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            
            const data = await response.json();
            this.classes = data.classes || [];
            console.log(`📚 Classes récupérées du Pi (via Flask): ${this.classes.join(', ')}`);
            return this.classes;
        } catch (error) {
            console.error('Erreur récupération classes:', error.message);
            return [];
        }
    }
    
    // Récupérer les statistiques DEPUIS LE Pi (via Flask)
    async loadStats() {
        if (!this.isConnected) return null;
        
        try {
            const response = await fetch(`${this.baseUrl}/stats`, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(3000)
            });
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            
            const data = await response.json();
            this.stats = {
                total_predictions: data.total_predictions || 0,
                normal_predictions: data.normal_predictions || 0,
                attack_predictions: data.attack_predictions || 0,
                alerts: data.alerts || 0
            };
            console.log(`📊 Stats récupérées du Pi (via Flask): ${this.stats.total_predictions} prédictions`);
            return this.stats;
        } catch (error) {
            console.error('Erreur récupération stats:', error.message);
            return null;
        }
    }
    
    // Récupérer le seuil d'alerte DEPUIS LE Pi (via Flask)
    async loadThreshold() {
        if (!this.isConnected) return null;
        
        try {
            const response = await fetch(`${this.baseUrl}/threshold`, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(3000)
            });
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            
            const data = await response.json();
            this.alertThreshold = data.alert_threshold || 0.90;
            console.log(`🎯 Seuil d'alerte récupéré du Pi (via Flask): ${this.alertThreshold}`);
            return this.alertThreshold;
        } catch (error) {
            console.error('Erreur récupération seuil:', error.message);
            return null;
        }
    }
    
    // Détection d'anomalie - UNIQUEMENT via le Pi (via Flask proxy)
    async detectAnomaly(message) {
        // Si pas connecté au Pi, retourner une erreur
        if (!this.isConnected) {
            console.error('❌ Impossible: API non connectée');
            return {
                success: false,
                error: 'API non connectée au Raspberry Pi',
                class: 'error',
                confidence: 0,
                is_attack: false,
                alert: false
            };
        }
        
        return await this.callFlaskAPI(message);
    }
    
    // Appel à l'API Flask qui proxy vers le Pi - SEULE source de vérité
    async callFlaskAPI(message) {
        const startTime = performance.now();
        
        try {
            // Préparer la requête pour Flask
            const requestBody = {
                can_id: message.arbitration_id,
                arbitration_id: message.arbitration_id,
                data: message.data.slice(0, 8)
            };
            
            if (message.timestamp) {
                requestBody.timestamp = message.timestamp;
            }
            
            console.log(`📤 [Flask→Pi] Envoi trame: ID=0x${message.arbitration_id.toString(16)}`);
            
            // Appel à l'API Flask (qui proxy vers le Pi)
            const response = await fetch(`${this.baseUrl}/predict`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestBody),
                signal: AbortSignal.timeout(5000)
            });
            
            const responseTime = performance.now() - startTime;
            
            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`HTTP ${response.status}: ${errorText}`);
            }
            
            const result = await response.json();
            
            console.log(`📥 [Flask←Pi] Réponse en ${responseTime.toFixed(1)}ms: ${result.class} (conf: ${(result.confidence * 100).toFixed(1)}%)`);
            
            // Retourner UNIQUEMENT les données du Pi
            return {
                success: result.success === true,
                class: result.class,
                confidence: result.confidence,
                is_attack: result.is_attack,
                alert: result.alert || (result.is_attack && result.confidence >= this.alertThreshold),
                response_time: responseTime,
                inference_time_ms: result.inference_time_ms,
                can_id: result.can_id,
                can_id_hex: result.can_id_hex || `0x${result.can_id?.toString(16).padStart(3, '0')}`,
                data: result.data || message.data,
                data_hex: result.data_hex,
                error: result.error
            };
            
        } catch (error) {
            console.error('❌ [Flask] Erreur API:', error.message);
            this.isConnected = false;
            this.lastError = error.message;
            
            // Retourner une erreur - PAS de simulation
            return {
                success: false,
                error: error.message,
                class: 'error',
                confidence: 0,
                is_attack: false,
                alert: false,
                response_time: performance.now() - startTime
            };
        }
    }
    
    // Rafraîchir les statistiques depuis le Pi (via Flask)
    async refreshStats() {
        return await this.loadStats();
    }
    
    // Modifier le seuil sur le Pi (via Flask)
    async setThreshold(threshold) {
        if (!this.isConnected) {
            console.error('❌ Impossible: API non connectée');
            return { success: false, error: 'API non connectée' };
        }
        
        try {
            const response = await fetch(`${this.baseUrl}/threshold`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ threshold: threshold }),
                signal: AbortSignal.timeout(3000)
            });
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            
            const result = await response.json();
            if (result.success) {
                this.alertThreshold = result.alert_threshold;
                console.log(`🎯 Seuil modifié sur le Pi (via Flask): ${this.alertThreshold}`);
            }
            return result;
        } catch (error) {
            console.error('Erreur modification seuil:', error.message);
            return { success: false, error: error.message };
        }
    }
    
    // Récupérer l'état du modèle (via Flask)
    async getModelInfo() {
        if (!this.isConnected) return null;
        
        try {
            const response = await fetch(`${this.baseUrl}/health`, {
                method: 'GET',
                signal: AbortSignal.timeout(3000)
            });
            return await response.json();
        } catch (error) {
            return null;
        }
    }
    
    // Tenter de reconnecter
    async reconnect() {
        console.log('🔄 Tentative de reconnexion au Pi (via Flask)...');
        this.isConnected = false;
        const success = await this.checkHealth();
        if (success) {
            await this.loadClasses();
            await this.loadStats();
            await this.loadThreshold();
        }
        return success;
    }
    
    // Getters - valeurs UNIQUEMENT du Pi
    isApiConnected() {
        return this.isConnected;
    }
    
    getClasses() {
        return this.classes;
    }
    
    getStats() {
        return this.stats;
    }
    
    getThreshold() {
        return this.alertThreshold;
    }
    
    getLastError() {
        return this.lastError;
    }
    
    // Calculs basés UNIQUEMENT sur les stats du Pi
    getAccuracy() {
        if (this.stats.total_predictions === 0) return 100;
        const correct = this.stats.normal_predictions + this.stats.attack_predictions;
        return ((correct / this.stats.total_predictions) * 100).toFixed(1);
    }
    
    getAttackRate() {
        if (this.stats.total_predictions === 0) return 0;
        return ((this.stats.attack_predictions / this.stats.total_predictions) * 100).toFixed(1);
    }
}

// Export par défaut
export default APIClient;