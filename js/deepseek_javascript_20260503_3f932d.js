// js/api.js — Brammo API Module (COMPLEET — 120 regels)
class BrammoAPI {
    constructor() {
        this.baseURL = window.location.hostname === 'localhost' 
            ? 'http://localhost:3000/api' 
            : 'https://api.brammo.com/api';
        this.token = localStorage.getItem('brammo_token') || null;
        this.tradingFee = 0.01;    // 1% handelsfee
        this.withdrawalFee = 0.01;  // 1% opnamekosten
        this.minWithdrawal = 20;    // Minimum opname €20
    }

    async request(endpoint, options = {}) {
        const { method = 'GET', body = null, requiresAuth = true } = options;
        const headers = { 'Content-Type': 'application/json' };
        if (requiresAuth && this.token) headers['Authorization'] = `Bearer ${this.token}`;

        try {
            const config = { method, headers };
            if (body) config.body = JSON.stringify(body);
            const response = await fetch(`${this.baseURL}${endpoint}`, config);
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || `Server fout (${response.status})`);
            }
            return await response.json();
        } catch (error) {
            console.error('API Error:', error.message);
            throw error;
        }
    }

    // Fees ophalen
    async getFees() {
        const data = await this.request('/fees', { requiresAuth: false });
        return data;
    }

    // Markten
    async getMarkets() {
        return await this.request('/markets', { requiresAuth: false });
    }

    // Saldo
    async getBalance() {
        return await this.request('/balance');
    }

    // Order plaatsen (1% handelsfee)
    async placeOrder({ market, side, orderType, amount, price, stopPrice }) {
        const numericAmount = parseFloat(amount);
        const fee = numericAmount * this.tradingFee;
        const total = numericAmount + fee;

        // Bevestiging vragen bij grote bedragen
        if (total > 1000) {
            const confirmed = confirm(
                `⚠️ Grote transactie\n\n` +
                `Bedrag: €${numericAmount.toFixed(2)}\n` +
                `Handelsfee (1%): €${fee.toFixed(2)}\n` +
                `Totaal: €${total.toFixed(2)}\n\n` +
                `Weet je het zeker?`
            );
            if (!confirmed) throw new Error('Transactie geannuleerd.');
        }

        const result = await this.request('/order', {
            method: 'POST',
            body: { market, side, orderType, amount, price, stopPrice },
        });

        window.dispatchEvent(new CustomEvent('brammo:orderPlaced', { 
            detail: { ...result, fee, total } 
        }));

        return { ...result, fee, total, feePercentage: '1%' };
    }

    // Opname aanvragen (1% opnamekosten)
    async requestWithdrawal({ asset, amount, address }) {
        const numericAmount = parseFloat(amount);

        if (isNaN(numericAmount) || numericAmount <= 0) {
            throw new Error('Voer een geldig bedrag in.');
        }

        if (numericAmount < this.minWithdrawal) {
            throw new Error(`Minimum opnamebedrag is €${this.minWithdrawal}.`);
        }

        const fee = numericAmount * this.withdrawalFee;
        const totalCost = numericAmount + fee;
        const received = numericAmount - (asset === 'EUR' ? fee : 0);

        // Bevestiging vragen
        const confirmed = confirm(
            `📤 Opname Bevestigen\n\n` +
            `Asset: ${asset}\n` +
            `Bedrag: ${numericAmount} ${asset}\n` +
            `Opnamekosten (1%): ${fee.toFixed(2)} ${asset}\n` +
            `Totale kosten: ${totalCost.toFixed(2)} ${asset}\n` +
            `Je ontvangt: ${received.toFixed(2)} ${asset}\n` +
            `Adres: ${address}\n\n` +
            `Doorgaan met opname?`
        );

        if (!confirmed) throw new Error('Opname geannuleerd.');

        const result = await this.request('/withdraw', {
            method: 'POST',
            body: { asset, amount: numericAmount.toString(), address },
        });

        window.dispatchEvent(new CustomEvent('brammo:withdrawalRequested', { 
            detail: { ...result, fee, totalCost, received } 
        }));

        return { ...result, fee, totalCost, received, feePercentage: '1%' };
    }

    // Transactie historie
    async getWithdrawals() {
        return await this.request('/withdrawals');
    }

    async getDeposits() {
        return await this.request('/deposits');
    }

    // Fee berekening helpers
    calculateTradingFee(amount) {
        return amount * this.tradingFee;
    }

    calculateWithdrawalFee(amount) {
        return Math.max(amount * this.withdrawalFee, 0);
    }

    calculateTotalWithTradingFee(amount) {
        return amount + this.calculateTradingFee(amount);
    }

    calculateTotalWithdrawal(amount) {
        const fee = this.calculateWithdrawalFee(amount);
        return { fee, total: amount + fee, received: amount };
    }

    formatCurrency(amount) {
        return new Intl.NumberFormat('nl-NL', {
            style: 'currency',
            currency: 'EUR',
            minimumFractionDigits: 2,
        }).format(amount);
    }
}

// Globale instantie
const brammo = new BrammoAPI();

document.addEventListener('DOMContentLoaded', () => {
    console.log('✅ Brammo API geladen');
    console.log('💰 Handelsfee:', brammo.tradingFee * 100 + '%');
    console.log('💸 Opnamekosten:', brammo.withdrawalFee * 100 + '%');
    console.log('🆓 Stortingen: Gratis');
});