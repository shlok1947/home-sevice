const API_URL = "http://localhost:3000/api";

async function searchWorkers() {
    const service = document.getElementById('serviceInput').value;
    const city = document.getElementById('cityInput').value;
    
    const res = await fetch(`${API_URL}/search?city=${city}&service=${service}`);
    const workers = await res.json();
    
    const grid = document.getElementById('workerGrid');
    grid.innerHTML = "";
    
    workers.forEach(w => {
        grid.innerHTML += `
            <div class="card">
                <h3>${w.name}</h3>
                <p>Kaam: ${w.service_type}</p>
                <p>Tajurba: ${w.experience} saal</p>
                <p>Shehar: ${w.city}</p>
                <span class="blur-text" id="phone-${w.id}">Mobile: +91 XXXXX-XXXXX</span>
                <button class="pay-btn" onclick="unlockNumber(${w.id})">₹${w.price_to_unlock} dekar number dekhein</button>
            </div>
        `;
    });
}

async function unlockNumber(id) {
    if(confirm("Kya aap ₹50 dena chahte hain?")) {
        const res = await fetch(`${API_URL}/unlock/${id}`);
        const data = await res.json();
        document.getElementById(`phone-${id}`).innerText = "Mobile: " + data.phone;
        document.getElementById(`phone-${id}`).style.filter = "none";
        alert("Payment Successful!");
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

    await fetch(`${API_URL}/register`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(data)
    });
    alert("Registered!");
    toggleRegForm();
}
