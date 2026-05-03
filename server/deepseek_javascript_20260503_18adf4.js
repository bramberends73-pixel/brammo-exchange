// server/server.js — VOLLEDIG BESTAND MET 1% OPNAMEKOSTEN
require('dotenv').config({ path: '../.env' });

const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fetch = require('node-fetch');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================
// CONFIGURATIE
// ============================================
const TRADING_FEE = 0.01;   // 1% handelsfee
const WITHDRAWAL_FEE = 0.01; // 1% opnamekosten
const MIN_WITHDRAWAL = 20;    // Minimum opname €20

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..')));

// ============================================
// BITVAVO API HELPER
// ============================================
function bitvavoRequest(method, endpoint, body = '') {
    const timestamp = Date.now();
    const signature = crypto
        .createHmac('sha256', process.env.BITVAVO_API_SECRET || '')
        .update(timestamp + method + '/v2' + endpoint + body)
        .digest('hex');

    const headers = {
        'Bitvavo-Access-Key': process.env.BITVAVO_API_KEY || '',
        'Bitvavo-Access-Signature': signature,
        'Bitvavo-Access-Timestamp': timestamp,
        'Content-Type': 'application/json',
    };

    return fetch((process.env.BITVAVO_API_URL || 'https://api.bitvavo.com/v2') + endpoint, {
        method,
        headers,
        body: body || undefined,
    }).then(res => {
        if (!res.ok) throw new Error(`Bitvavo API fout: ${res.status}`);
        return res.json();
    });
}

// ============================================
// API ENDPOINTS
// ============================================

// Gezondheidscheck — toon alle fees
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        status: 'online',
        version: '1.0.0',
        tradingFee: '1%',
        withdrawalFee: '1%',
        minWithdrawal: MIN_WITHDRAWAL,
        timestamp: new Date().toISOString(),
    });
});

// Fee-informatie endpoint
app.get('/api/fees', (req, res) => {
    res.json({
        success: true,
        fees: {
            trading: {
                percentage: 1.0,
                description: '1% per transactie',
                appliesTo: ['buy', 'sell', 'market', 'limit', 'stopLoss', 'takeProfit'],
            },
            withdrawal: {
                percentage: 1.0,
                minimum: MIN_WITHDRAWAL,
                description: '1% over het opnamebedrag, minimum €20',
            },
            deposit: {
                percentage: 0,
                description: 'Gratis stortingen',
            },
        },
    });
});

// Markten ophalen
app.get('/api/markets', async (req, res) => {
    try {
        const markets = await bitvavoRequest('GET', '/markets');
        const prices = await bitvavoRequest('GET', '/ticker/price');

        const combined = markets
            .filter(m => m.status === 'trading')
            .map(market => {
                const priceData = prices.find(p => p.market === market.market) || {};
                return {
                    ...market,
                    lastPrice: priceData.price || null,
                    base: market.market.split('-')[0],
                    quote: market.market.split('-')[1],
                };
            });

        res.json({ success: true, data: combined, count: combined.length });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Alle tickers
app.get('/api/ticker/all', async (req, res) => {
    try {
        const tickers = await bitvavoRequest('GET', '/ticker/price');
        res.json({ success: true, data: tickers });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Saldo opvragen
app.get('/api/balance', async (req, res) => {
    try {
        const balance = await bitvavoRequest('GET', '/balance');
        res.json({ success: true, data: balance });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Order plaatsen (met 1% handelsfee)
app.post('/api/order', async (req, res) => {
    const { market, side, orderType, amount, price, stopPrice } = req.body;

    if (!market || !side || !orderType || !amount) {
        return res.status(400).json({
            success: false,
            error: 'Missende verplichte velden.',
        });
    }

    try {
        const orderData = {
            market,
            side,
            orderType,
            amount: amount.toString(),
        };

        if (price) orderData.price = price.toString();
        if (stopPrice) orderData.triggerAmount = stopPrice.toString();

        const order = await bitvavoRequest('POST', '/order', JSON.stringify(orderData));

        // 1% handelsfee
        const numericAmount = parseFloat(amount);
        const tradingFee = numericAmount * TRADING_FEE;

        res.json({
            success: true,
            order,
            tradingFee: tradingFee,
            tradingFeePercentage: '1%',
            message: `Order geplaatst. Handelsfee (1%): €${tradingFee.toFixed(2)}`,
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ============================================
// OPNAME ENDPOINT (met 1% opnamekosten)
// ============================================
app.post('/api/withdraw', async (req, res) => {
    const { asset, amount, address } = req.body;

    // Validatie
    if (!asset || !amount || !address) {
        return res.status(400).json({
            success: false,
            error: 'Vul alle velden in: asset, amount, address',
        });
    }

    const numericAmount = parseFloat(amount);

    if (isNaN(numericAmount) || numericAmount <= 0) {
        return res.status(400).json({
            success: false,
            error: 'Voer een geldig bedrag in.',
        });
    }

    // 1% opnamekosten berekenen
    const withdrawalFee = numericAmount * WITHDRAWAL_FEE;
    const totalCost = numericAmount + withdrawalFee;

    // Minimum opname check
    if (numericAmount < MIN_WITHDRAWAL) {
        return res.status(400).json({
            success: false,
            error: `Minimum opnamebedrag is €${MIN_WITHDRAWAL}.`,
        });
    }

    try {
        // Controleer saldo
        const balance = await bitvavoRequest('GET', '/balance');
        const assetBalance = balance.find(b => b.symbol === asset);

        if (!assetBalance || parseFloat(assetBalance.available) < totalCost) {
            return res.status(400).json({
                success: false,
                error: `Onvoldoende saldo. Je hebt ${assetBalance?.available || 0} ${asset}, nodig: ${totalCost} ${asset} (inclusief 1% fee).`,
                available: assetBalance?.available || 0,
                required: totalCost,
                fee: withdrawalFee,
            });
        }

        // Voer opname uit via Bitvavo
        const withdrawal = await bitvavoRequest('POST', '/withdrawal', JSON.stringify({
            symbol: asset,
            amount: numericAmount.toString(),
            address: address,
        }));

        res.json({
            success: true,
            withdrawal,
            amount: numericAmount,
            fee: withdrawalFee,
            feePercentage: '1%',
            totalCost: totalCost,
            receivedByUser: numericAmount - (asset === 'EUR' ? withdrawalFee : 0),
            message: `Opname van ${numericAmount} ${asset} in behandeling. Opnamekosten (1%): ${withdrawalFee} ${asset}. Je ontvangt: ${numericAmount - (asset === 'EUR' ? withdrawalFee : 0)} ${asset}.`,
        });
    } catch (err) {
        res.status(500).json({
            success: false,
            error: err.message || 'Opname mislukt. Probeer opnieuw.',
        });
    }
});

// Opname geschiedenis
app.get('/api/withdrawals', async (req, res) => {
    try {
        const withdrawals = await bitvavoRequest('GET', '/withdrawalHistory');
        
        // Voeg fee-informatie toe
        const enriched = withdrawals.map(w => ({
            ...w,
            brammoFee: parseFloat(w.amount || 0) * WITHDRAWAL_FEE,
            brammoFeePercentage: '1%',
        }));

        res.json({ success: true, data: enriched });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Stortingen (gratis)
app.get('/api/deposits', async (req, res) => {
    try {
        const deposits = await bitvavoRequest('GET', '/depositHistory');
        res.json({
            success: true,
            data: deposits,
            fee: 0,
            message: 'Stortingen zijn gratis.',
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ============================================
// FALLBACK
// ============================================
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'index.html'));
});

// ============================================
// START SERVER
// ============================================
app.listen(PORT, () => {
    console.log('╔══════════════════════════════════════════╗');
    console.log('║   🚀 BRAMMO EXCHANGE v1.0.0              ║');
    console.log(`║   🌐 Server draait op poort ${PORT}         ║`);
    console.log('║   💰 Handelsfee: 1%                      ║');
    console.log('║   💸 Opnamekosten: 1%                    ║');
    console.log('║   🆓 Stortingen: Gratis                  ║');
    console.log('╚══════════════════════════════════════════╝');
});