const API_URL = "/api";
let razorpayKeyId = "";

async function loadConfig() {
    const res = await fetch(`${API_URL}/config`);
    if (!res.ok) throw new Error("Unable to load payment configuration");
    const config = await res.json();
    razorpayKeyId = config.razorpayKeyId;
}
loadConfig().catch(console.error);

async function searchWorkers() {
    const service = document.getElementById('serviceInput').value.trim();
    const city = document.getElementById('cityInput').value.trim();

    if (!service || !city) {
        alert("City aur service select/enter karo.");
        return;
    }

    const res = await fetch(`${API_URL}/search?city=${encodeURIComponent(city)}&service=${encodeURIComponent(service)}`);
    const workers = await res.json();

    const grid = document.getElementById('workerGrid');
    grid.innerHTML = "";

    workers.forEach(w => {
        const card = document.createElement('div');
        card.className = 'card';

        card.innerHTML = `
            <h3></h3>
            <p>Kaam: ${escapeHtml(w.service_type)}</p>
            <p>Tajurba: ${escapeHtml(String(w.experience))} saal</p>
            <p>Shehar: ${escapeHtml(w.city)}</p>
            <span class="blur-phone" id="phone-${w.id}">Mobile: +91 XXXXX-XXXXX</span>
            <button class="pay-btn">₹${Number(w.price_to_unlock)} dekar number dekhein</button>
        `;

        card.querySelector('h3').textContent = w.name;
        card.querySelector('.pay-btn').addEventListener('click', () => {
            unlockNumber(w.id, Number(w.price_to_unlock));
        });
        grid.appendChild(card);
    });
}

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

async function unlockNumber(workerId, price) {
    try {
        if (!razorpayKeyId) await loadConfig();

        const orderRes = await fetch(`${API_URL}/create-order`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount: price, workerId })
        });

        const order = await orderRes.json();
        if (!orderRes.ok) throw new Error(order.message || "Order create nahi hua.");

        const options = {
            key: razorpayKeyId,
            amount: order.amount,
            currency: "INR",
            name: "ServiceWala",
            description: "Worker Number Unlock Charge",
            order_id: order.id,
            handler: async function (response) {
                const verifyRes = await fetch(`${API_URL}/verify-payment`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        razorpay_order_id: response.razorpay_order_id,
                        razorpay_payment_id: response.razorpay_payment_id,
                        razorpay_signature: response.razorpay_signature,
                        workerId
                    })
                });

                const result = await verifyRes.json();
                if (result.status === "success") {
                    const phoneElement = document.getElementById(`phone-${workerId}`);
                    phoneElement.innerText = "Mobile: " + result.phone;
                    phoneElement.style.filter = "none";
                    phoneElement.style.background = "#e6fffa";
                    alert("Payment Successful! Worker ka number unlock ho gaya.");
                } else {
                    alert(result.message || "Payment verify nahi ho payi!");
                }
            },
            prefill: { name: "", email: "" },
            theme: { color: "#2563eb" }
        };

        const rzp = new Razorpay(options);
        rzp.open();
    } catch (err) {
        console.error(err);
        alert(err.message || "Payment start nahi ho paya.");
    }
}

function toggleRegForm() {
    const m = document.getElementById('regModal');
    m.style.display = (m.style.display === "block") ? "none" : "block";
}

async function saveWorker() {
    const data = {
        name: document.getElementById('regName').value,
        service: document.getElementById('regService').value,
        exp: document.getElementById('regExp').value,
        city: document.getElementById('regCity').value,
        phone: document.getElementById('regPhone').value
    };

    const res = await fetch(`${API_URL}/register`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(data)
    });

    const result = await res.json();
    if (!res.ok) {
        alert(result.message || "Registration failed.");
        return;
    }

    alert("Registered!");
    toggleRegForm();
}
