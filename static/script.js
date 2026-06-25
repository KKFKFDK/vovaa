import * as THREE from "three";
import { OrbitControls } from "https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js";

const DEG = Math.PI / 180;

//параметры
const CIVIL_TWILIGHT_DEG = -5.5;
const REFRACTION_DEG = 0.0;

const TERMINATOR_ELEVATION_DEG = CIVIL_TWILIGHT_DEG + REFRACTION_DEG;
const TIME_ANIMATE = 1000; //

let cities = [];

async function loadCitiesFromDB() {
    try {
        const timestamp = Date.now();
        const response = await fetch(`/api/cities?_=${timestamp}`, {
            method: 'GET',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        cities = data.cities;
        return cities;
    } catch (error) {
        console.error('Ошибка загрузки городов:', error);
        cities = getFallbackCities();
        return cities;
    }
}


const scene = new THREE.Scene();
scene.background = new THREE.Color(0x010118);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 2000);
camera.position.set(0, 0.2, 3.8);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.autoRotate = false;
controls.enableZoom = true;
controls.zoomSpeed = 1.2;
controls.enablePan = false;
controls.rotateSpeed = 1.0;
controls.target.set(0, 0, 0);
const ambientLight = new THREE.AmbientLight(0x222222, 0.12);
scene.add(ambientLight);
const sunLight = new THREE.DirectionalLight(0xffeedd, 1.2);
sunLight.position.set(5, 3, 5);
scene.add(sunLight);
const sunDirectionWorld = new THREE.Vector3();
const starGeometry = new THREE.BufferGeometry();
const starCount = 3500;
const starPositions = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i++) {
    starPositions[i*3] = (Math.random() - 0.5) * 800;
    starPositions[i*3+1] = (Math.random() - 0.5) * 800;
    starPositions[i*3+2] = (Math.random() - 0.5) * 400 - 100;
}
starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
const starMaterial = new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0.8 });
const stars = new THREE.Points(starGeometry, starMaterial);
scene.add(stars);

const textureLoader = new THREE.TextureLoader();
const earthMap = textureLoader.load("https://threejs.org/examples/textures/planets/earth_atmos_2048.jpg");
const earthBumpMap = textureLoader.load("https://threejs.org/examples/textures/planets/earth_normal_2048.jpg");
const earthSpecularMap = textureLoader.load("https://threejs.org/examples/textures/planets/earth_specular_2048.jpg");

const earthUniforms = {
    map: { value: earthMap },
    bumpMap: { value: earthBumpMap },
    specularMap: { value: earthSpecularMap },
    uSunDirection: { value: sunDirectionWorld },
    uTerminatorSin: { value: Math.sin(TERMINATOR_ELEVATION_DEG * DEG) },
    uNightLevel: { value: 1.0 },
    uDayLevel: { value: 1.0 },
    uTwilightWidth: { value: 0.08 }
};

const earthMaterial = new THREE.ShaderMaterial({
    uniforms: earthUniforms,
    vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vViewPosition;
        void main() {
            vUv = uv;
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vViewPosition = -mvPosition.xyz;
            gl_PointSize = 1.0;
            gl_Position = projectionMatrix * mvPosition;
        }
    `,
    fragmentShader: `
        uniform sampler2D map;
        uniform sampler2D bumpMap;
        uniform sampler2D specularMap;
        uniform vec3 uSunDirection;
        uniform float uTerminatorSin;
        uniform float uNightLevel;
        uniform float uDayLevel;
        uniform float uTwilightWidth;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vViewPosition;

        void main() {
            vec3 albedo = texture2D(map, vUv).rgb;
            vec3 dx = dFdx(vWorldNormal);
            vec3 dy = dFdy(vWorldNormal);
            float bumpFactor = (texture2D(bumpMap, vUv).r - 0.5) * 0.09;
            vec3 perturbedNormal = normalize(vWorldNormal + bumpFactor * (dx + dy));

            vec3 sunDir = normalize(uSunDirection);
            float sunDot = dot(perturbedNormal, sunDir);

            float w = uTwilightWidth;
            float twilight = smoothstep(uTerminatorSin - w, uTerminatorSin + w * 0.55, sunDot);
            float softDiffuse = smoothstep(uTerminatorSin - w * 1.4, uTerminatorSin + w * 0.9, sunDot);
            float lighting = mix(uNightLevel, uDayLevel, twilight) * (0.32 + 0.68 * softDiffuse);

            float edgeBand = smoothstep(uTerminatorSin - w * 1.1, uTerminatorSin - w * 0.15, sunDot)
                           * (1.0 - smoothstep(uTerminatorSin + w * 0.05, uTerminatorSin + w * 0.75, sunDot));
            vec3 dawnColor = vec3(1.0, 0.62, 0.32);
            vec3 nightTint = vec3(0.12, 0.16, 0.38);
            vec3 litAlbedo = mix(albedo * nightTint, albedo, twilight);
            litAlbedo = mix(litAlbedo, albedo * dawnColor, edgeBand * 0.55);
            litAlbedo += dawnColor * edgeBand * 0.12;

            float specMask = texture2D(specularMap, vUv).r;
            vec3 viewDir = normalize(vViewPosition);
            vec3 halfVec = normalize(sunDir + viewDir);
            float spec = pow(max(dot(perturbedNormal, halfVec), 0.0), 22.0) * specMask * twilight * 0.45;

            vec3 finalColor = litAlbedo * lighting + vec3(spec);
            gl_FragColor = vec4(finalColor, 1.0);
        }
    `
});

const earthGeometry = new THREE.SphereGeometry(1.0, 256, 256);
const earth = new THREE.Mesh(earthGeometry, earthMaterial);
scene.add(earth);

const atmosGeometry = new THREE.SphereGeometry(1.012, 128, 128);
const atmosMaterial = new THREE.MeshPhongMaterial({
    color: 0x88bbff,
    emissive: 0x112244,
    transparent: true,
    opacity: 0.09,
    side: THREE.BackSide
});
const atmosphere = new THREE.Mesh(atmosGeometry, atmosMaterial);
scene.add(atmosphere);
function createRealisticSun() {
    const sunGroup = new THREE.Group();
    const sunRadius = 0.35;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    gradient.addColorStop(0, '#fffbe6');
    gradient.addColorStop(0.3, '#ffdd44');
    gradient.addColorStop(0.6, '#ff8800');
    gradient.addColorStop(0.8, '#cc4400');
    gradient.addColorStop(1, '#661100');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 8000; i++) {
        const x = Math.random() * 512;
        const y = Math.random() * 512;
        const radius = Math.random() * 6 + 1;
        const alpha = Math.random() * 0.3 + 0.05;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, ${200 + Math.random() * 55}, ${100 + Math.random() * 100}, ${alpha})`;
        ctx.fill();
    }
    for (let i = 0; i < 30; i++) {
        const x = Math.random() * 512;
        const y = Math.random() * 512;
        const radius = Math.random() * 15 + 5;
        const gradient2 = ctx.createRadialGradient(x, y, 0, x, y, radius);
        gradient2.addColorStop(0, `rgba(255, 255, 230, ${Math.random() * 0.4 + 0.3})`);
        gradient2.addColorStop(1, `rgba(255, 200, 100, 0)`);
        ctx.fillStyle = gradient2;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);

    const sunGeometry = new THREE.SphereGeometry(sunRadius, 64, 64);
    const sunMaterial = new THREE.MeshBasicMaterial({
        map: texture,
        color: 0xffdd44,
    });
    const sunMesh = new THREE.Mesh(sunGeometry, sunMaterial);
    sunGroup.add(sunMesh);

    const glowMaterials = [
        { color: 0xff8800, size: sunRadius * 2.2, opacity: 0.15 },
        { color: 0xff6600, size: sunRadius * 3.5, opacity: 0.08 },
        { color: 0xff4400, size: sunRadius * 5.0, opacity: 0.04 },
    ];

    glowMaterials.forEach(({ color, size, opacity }) => {
        const glowGeometry = new THREE.SphereGeometry(size, 32, 32);
        const glowMaterial = new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: opacity,
            side: THREE.BackSide,
            depthWrite: false,
        });
        const glowMesh = new THREE.Mesh(glowGeometry, glowMaterial);
        sunGroup.add(glowMesh);
    });
    const coronaCanvas = document.createElement('canvas');
    coronaCanvas.width = 512;
    coronaCanvas.height = 512;
    const cctx = coronaCanvas.getContext('2d');
    const centerX = 256;
    const centerY = 256;
    const maxRadius = 200;
    const coronaGradient = cctx.createRadialGradient(centerX, centerY, 20, centerX, centerY, maxRadius);
    coronaGradient.addColorStop(0, 'rgba(255, 220, 150, 0)');
    coronaGradient.addColorStop(0.1, 'rgba(255, 220, 150, 0.05)');
    coronaGradient.addColorStop(0.3, 'rgba(255, 200, 100, 0.1)');
    coronaGradient.addColorStop(0.6, 'rgba(255, 180, 80, 0.05)');
    coronaGradient.addColorStop(1, 'rgba(255, 150, 50, 0)');
    cctx.fillStyle = coronaGradient;
    cctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 60; i++) {
        const angle = (i / 60) * Math.PI * 2 + Math.random() * 0.1;
        const length = 80 + Math.random() * 120;
        const width = 3 + Math.random() * 8;
        const alpha = 0.02 + Math.random() * 0.06;
        const x1 = centerX + Math.cos(angle) * 30;
        const y1 = centerY + Math.sin(angle) * 30;
        const x2 = centerX + Math.cos(angle) * (30 + length);
        const y2 = centerY + Math.sin(angle) * (30 + length);

        cctx.beginPath();
        cctx.moveTo(x1 - Math.sin(angle) * width, y1 + Math.cos(angle) * width);
        cctx.lineTo(x1 + Math.sin(angle) * width, y1 - Math.cos(angle) * width);
        cctx.lineTo(x2 + Math.sin(angle) * width * 0.3, y2 - Math.cos(angle) * width * 0.3);
        cctx.lineTo(x2 - Math.sin(angle) * width * 0.3, y2 + Math.cos(angle) * width * 0.3);
        cctx.closePath();
        cctx.fillStyle = `rgba(255, 220, 180, ${alpha})`;
        cctx.fill();
    }

    const coronaTexture = new THREE.CanvasTexture(coronaCanvas);
    const coronaMaterial = new THREE.SpriteMaterial({
        map: coronaTexture,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.6,
    });
    const coronaSprite = new THREE.Sprite(coronaMaterial);
    coronaSprite.scale.set(sunRadius * 10, sunRadius * 10, 1);
    sunGroup.add(coronaSprite);

    const lensCanvas = document.createElement('canvas');
    lensCanvas.width = 256;
    lensCanvas.height = 256;
    const lctx = lensCanvas.getContext('2d');

    const lgradient = lctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    lgradient.addColorStop(0, 'rgba(255, 255, 230, 0.3)');
    lgradient.addColorStop(0.2, 'rgba(255, 255, 200, 0.15)');
    lgradient.addColorStop(0.5, 'rgba(255, 200, 100, 0.05)');
    lgradient.addColorStop(1, 'rgba(255, 200, 100, 0)');
    lctx.fillStyle = lgradient;
    lctx.fillRect(0, 0, 256, 256);
    lctx.strokeStyle = 'rgba(255, 255, 230, 0.08)';
    lctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI + Math.PI / 4;
        lctx.beginPath();
        lctx.moveTo(128, 128);
        lctx.lineTo(128 + Math.cos(angle) * 120, 128 + Math.sin(angle) * 120);
        lctx.stroke();
    }

    const lensTexture = new THREE.CanvasTexture(lensCanvas);
    const lensMaterial = new THREE.SpriteMaterial({
        map: lensTexture,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    });
    const lensSprite = new THREE.Sprite(lensMaterial);
    lensSprite.scale.set(sunRadius * 20, sunRadius * 20, 1);
    sunGroup.add(lensSprite);

    return sunGroup;
}

const sunObject = createRealisticSun();
scene.add(sunObject);

function createFlagMarker(latDeg, lonDeg, color = 0xff3333, size = 0.03) {
    const latRad = latDeg * Math.PI / 180;
    const lonRad = lonDeg * Math.PI / 180;
    const r = 1.01;
    const x = r * Math.cos(latRad) * Math.cos(lonRad);
    const y = r * Math.sin(latRad);
    const z = r * Math.cos(latRad) * Math.sin(lonRad);
    const group = new THREE.Group();

    const poleGeo = new THREE.CylinderGeometry(size * 0.06, size * 0.08, size * 1.4, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xccaa66 });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = size * 0.6;
    group.add(pole);

    const flagGeo = new THREE.BoxGeometry(size * 0.65, size * 0.4, size * 0.02);
    const flagMat = new THREE.MeshStandardMaterial({ color: color });
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(size * 0.35, size * 0.85, 0);
    group.add(flag);

    group.position.set(x, y, z);

    group.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(x, y, z).normalize()
    );

    return group;
}

function createLabel(text, latDeg, lonDeg, color = '#ff8888') {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');

    context.fillStyle = 'rgba(0,0,0,0)';
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.font = 'Bold 22px "Segoe UI"';
    context.fillStyle = color;
    context.shadowBlur = 3;
    context.shadowColor = 'black';
    context.textAlign = 'center';
    context.fillText(text, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({
        map: texture,
        depthTest: false
    });

    const sprite = new THREE.Sprite(material);

    const latRad = latDeg * Math.PI / 180;
    const lonRad = lonDeg * Math.PI / 180;

    const r = 1.08;
    const x = r * Math.cos(latRad) * Math.cos(lonRad);
    const y = r * Math.sin(latRad);
    const z = r * Math.cos(latRad) * Math.sin(lonRad);

    sprite.position.set(x, y, z);

    if (text === "Ваня/Макс/Тёма/Юля/Диана") {
        sprite.scale.set(0.65, 0.11, 1);
    } else {
        sprite.scale.set(0.22, 0.11, 1);
    }

    return sprite;
}

const allClickableObjects = [];
const cityDataMap = new Map();
let markersGroup = new THREE.Group();
let labelsGroup = new THREE.Group();
scene.add(markersGroup);
scene.add(labelsGroup);

function createCityMarkers(citiesData) {
    allClickableObjects.length = 0;
    cityDataMap.clear();
    scene.remove(markersGroup);
    scene.remove(labelsGroup);
    markersGroup = new THREE.Group();
    labelsGroup = new THREE.Group();
    scene.add(markersGroup);
    scene.add(labelsGroup);

    citiesData.forEach(city => {
        const colorHex = parseInt(city.color.replace('#', ''), 16);

        const flag = createFlagMarker(city.lat, city.lon, colorHex, 0.035);
        markersGroup.add(flag);

        const label = createLabel(city.name, city.lat, city.lon, city.flagColor);
        labelsGroup.add(label);

        flag.children.forEach(child => {
            allClickableObjects.push(child);
            cityDataMap.set(child, city);
        });
    });

    console.log(`Создано маркеров для ${citiesData.length} городов`);
}

function createCityPanel(citiesData) {
    const oldPanel = document.getElementById('city-panel');
    if (oldPanel) {
        oldPanel.remove();
    }

    const oldStyle = document.getElementById('city-panel-style');
    if (oldStyle) {
        oldStyle.remove();
    }

    const style = document.createElement('style');
    style.id = 'city-panel-style';
    style.textContent = `
        #city-panel {
            position: absolute;
            top: 20px;
            right: 20px;
            z-index: 100;
            background: rgba(0,0,0,0.85);
            backdrop-filter: blur(10px);
            border-radius: 16px;
            padding: 12px;
            color: white;
            font-family: 'Segoe UI', sans-serif;
            min-width: 220px;
            border: 1px solid rgba(255,170,68,0.3);
            box-shadow: 0 4px 20px rgba(0,0,0,0.5);
            max-height: 80vh;
            overflow-y: auto;
        }
        #city-panel::-webkit-scrollbar {
            width: 5px;
        }
        #city-panel::-webkit-scrollbar-track {
            background: rgba(255,255,255,0.1);
            border-radius: 10px;
        }
        #city-panel::-webkit-scrollbar-thumb {
            background: #ffaa44;
            border-radius: 10px;
        }
        .panel-title {
            font-size: 14px;
            font-weight: bold;
            margin-bottom: 10px;
            padding-bottom: 8px;
            border-bottom: 1px solid rgba(255,255,255,0.2);
            text-align: center;
            color: #ffaa44;
        }
        .city-count {
            font-size: 11px;
            color: #888;
            text-align: center;
            margin-bottom: 8px;
        }
        .cities-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
            max-height: 300px;
            overflow-y: auto;
        }
        .city-item {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 8px 10px;
            background: rgba(255,255,255,0.1);
            border-radius: 10px;
            font-size: 12px;
            transition: 0.2s;
        }
        .city-item:hover {
            background: rgba(255,170,68,0.2);
            transform: translateX(-2px);
        }
        .city-color {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            flex-shrink: 0;
        }
        .city-name {
            font-weight: bold;
            flex: 1;
        }
        .city-coords {
            font-size: 10px;
            opacity: 0.7;
            font-family: monospace;
        }
        .city-btn {
            background: #ffaa44;
            border: none;
            padding: 4px 10px;
            border-radius: 20px;
            font-size: 11px;
            font-weight: bold;
            cursor: pointer;
            transition: 0.2s;
            color: #1a1a2a;
        }
        .city-btn:hover {
            background: #ffcc66;
            transform: scale(1.05);
        }
        .cities-list::-webkit-scrollbar {
            width: 5px;
        }
        .cities-list::-webkit-scrollbar-track {
            background: rgba(255,255,255,0.1);
            border-radius: 10px;
        }
        .cities-list::-webkit-scrollbar-thumb {
            background: #ffaa44;
            border-radius: 10px;
        }
        @media (max-width: 600px) {
            #city-panel {
                top: auto;
                bottom: 20px;
                right: 20px;
                left: 20px;
                max-width: none;
            }
            .cities-list {
                max-height: 200px;
            }
        }
    `;
    document.head.appendChild(style);

    const panel = document.createElement('div');
    panel.id = 'city-panel';
    panel.innerHTML = `
        <div class="panel-title">🌍 Города</div>
        <div class="city-count">${citiesData.length} городов</div>
        <div class="cities-list" id="cities-list"></div>
    `;
    document.body.appendChild(panel);

    const list = document.getElementById('cities-list');
    citiesData.forEach(city => {
        const item = document.createElement('div');
        item.className = 'city-item';
        item.innerHTML = `
            <div class="city-color" style="background-color: ${city.color}"></div>
            <div class="city-name">${city.name}</div>
            <div class="city-coords">${city.lat.toFixed(2)}°, ${city.lon.toFixed(2)}°</div>
            ${city.url ? `<button class="city-btn" data-url="${city.url}">📹</button>` : ''}
        `;
        list.appendChild(item);
    });

    document.querySelectorAll('.city-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const url = btn.getAttribute('data-url');
            if (url) {
                window.open(url, '_blank');
            }
        });
    });
}

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

function isPointVisible(pointWorldPos, camera, earthCenter, earthRadius) {
    const direction = new THREE.Vector3().subVectors(pointWorldPos, camera.position).normalize();
    const raycasterTest = new THREE.Raycaster(camera.position, direction);
    const intersects = raycasterTest.intersectObject(earth);
    const distToPoint = camera.position.distanceTo(pointWorldPos);

    if (intersects.length > 0) {
        const hitPoint = intersects[0].point;
        const distToHit = camera.position.distanceTo(hitPoint);
        if (distToHit < distToPoint - 0.02) {
            return false;
        }
    }
    return true;
}

function onMouseClick(event) {
    mouse.x = (event.clientX / renderer.domElement.clientWidth) * 2 - 1;
    mouse.y = -(event.clientY / renderer.domElement.clientHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(allClickableObjects);

    if (intersects.length > 0) {
        const clickedObject = intersects[0].object;
        const city = cityDataMap.get(clickedObject);

        if (city) {
            const worldPos = clickedObject.getWorldPosition(new THREE.Vector3());
            const earthCenter = new THREE.Vector3(0, 0, 0);
            const earthRadius = 1.0;

            if (isPointVisible(worldPos, camera, earthCenter, earthRadius)) {
                if (city.url) {
                    window.open(city.url, '_blank');
                } else {
                    alert(`Веб-камера для ${city.name} пока не добавлена`);
                }
            }
        }
    }
}

window.addEventListener('click', onMouseClick, false);

function onMouseMove(event) {
    mouse.x = (event.clientX / renderer.domElement.clientWidth) * 2 - 1;
    mouse.y = -(event.clientY / renderer.domElement.clientHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(allClickableObjects);

    let showPointer = false;

    if (intersects.length > 0) {
        const worldPos = intersects[0].object.getWorldPosition(new THREE.Vector3());
        const earthCenter = new THREE.Vector3(0, 0, 0);
        const earthRadius = 1.0;

        if (isPointVisible(worldPos, camera, earthCenter, earthRadius)) {
            showPointer = true;
        }
    }

    renderer.domElement.style.cursor = showPointer ? 'pointer' : 'default';
}

window.addEventListener('mousemove', onMouseMove, false);

//вычислоения
function julianDate(ms) {
    return ms / 86400000 + 2440587.5;
}

function normalizeAngleDeg(deg) {
    return ((deg % 360) + 360) % 360;
}

function normalizeAngleRad(rad) {
    const twoPi = Math.PI * 2;
    return ((rad % twoPi) + twoPi) % twoPi;
}

function solarDeclinationRad(ms) {
    const jd = julianDate(ms);
    const T = (jd - 2451545.0) / 36525.0;
    const L0 = normalizeAngleDeg(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
    const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * DEG;
    const C = ((1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)) * DEG;
    const sunLon = L0 * DEG + C;
    const obliquity = (23.439291 - 0.0130042 * T - 0.00000016 * T * T + 0.000000504 * T * T * T) * DEG;
    return Math.asin(Math.sin(obliquity) * Math.sin(sunLon));
}

function sunRightAscensionRad(ms) {
    const jd = julianDate(ms);
    const T = (jd - 2451545.0) / 36525.0;
    const L0 = normalizeAngleDeg(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
    const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * DEG;
    const C = ((1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)) * DEG;
    const sunLon = L0 * DEG + C;
    const obliquity = (23.439291 - 0.0130042 * T - 0.00000016 * T * T + 0.000000504 * T * T * T) * DEG;
    return Math.atan2(Math.cos(obliquity) * Math.sin(sunLon), Math.cos(sunLon));
}

function greenwichSiderealRad(ms) {
    const jd = julianDate(ms);
    const T = (jd - 2451545.0) / 36525.0;
    let gmst = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - (T * T * T) / 38710000.0;
    return normalizeAngleRad(gmst * DEG);
}

function equationOfTimeMinutes(ms) {
    const jd = julianDate(ms);
    const T = (jd - 2451545.0) / 36525.0;
    const L0 = normalizeAngleDeg(280.46646 + 36000.76983 * T + 0.0003032 * T * T) * DEG;
    const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * DEG;
    const C = ((1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)) * DEG;
    const sunLon = L0 + C;
    const obliquity = (23.439291 - 0.0130042 * T - 0.00000016 * T * T + 0.000000504 * T * T * T) * DEG;
    const y = Math.tan(obliquity / 2) ** 2;
    const L0rad = normalizeAngleRad(L0);
    const eotRad = y * Math.sin(2 * L0rad) - 2 * 0.016708634 * Math.sin(M) + 4 * 0.016708634 * y * Math.sin(M) * Math.cos(2 * L0rad) - 0.5 * y * y * Math.sin(4 * L0rad) - 1.25 * 0.000279 * Math.sin(2 * M);
    return eotRad * 4 * 180 / Math.PI;
}

function subsolarPoint(ms) {
    const decl = solarDeclinationRad(ms);
    const gmst = greenwichSiderealRad(ms);
    const ra = sunRightAscensionRad(ms);
    let lon = gmst - ra;
    lon = ((lon + Math.PI) % (2 * Math.PI)) - Math.PI;
    return { lat: decl, lon: lon };
}

function getSunDirectionFromSubsolar(latRad, lonRad, outVec) {
    const cosLat = Math.cos(latRad);
    outVec.set(
        cosLat * Math.cos(lonRad),
        Math.sin(latRad),
        cosLat * Math.sin(lonRad)
    ).normalize();
}

let currentTimestamp = Date.now();
let manualMode = false;
let sunAnimActive = false;
let sunAnimStart = 0;
let sunAnimDuration = TIME_ANIMATE;

const sunAnimFrom = new THREE.Vector3();
const sunAnimTo = new THREE.Vector3();

function updateSunAndShader() {
    const sub = subsolarPoint(currentTimestamp);
    getSunDirectionFromSubsolar(sub.lat, sub.lon, sunDirectionWorld);
    earthMaterial.uniforms.uSunDirection.value = sunDirectionWorld;
    sunLight.position.copy(sunDirectionWorld.clone().multiplyScalar(8));
    sunLight.intensity = 1.1;
    updateInfoPanel();
    updateSunObjectPosition();
}

function updateSunObjectPosition() {
    const distance = 15;
    const pos = sunDirectionWorld.clone().multiplyScalar(distance);
    sunObject.position.copy(pos);
    sunObject.lookAt(camera.position);
}

function updateInfoPanel() {
    const utcDate = new Date(currentTimestamp);
    const utcString = utcDate.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
    document.getElementById("utc").innerHTML = `🕒 UTC: ${utcString}`;

    const declDeg = solarDeclinationRad(currentTimestamp) * 180 / Math.PI;
    const eotMin = equationOfTimeMinutes(currentTimestamp);
    const sub = subsolarPoint(currentTimestamp);
    const subLonDeg = (sub.lon * 180 / Math.PI).toFixed(1);

    let seasonText = "";
    if (declDeg > 8) seasonText = "☀Северное лето (июнь-август)";
    else if (declDeg < -8) seasonText = "❄Северная зима (декабрь-февраль)";
    else if (declDeg > 0) seasonText = "Весна в Северном полушарии";
    else seasonText = "Осень в Северном полушарии";

    document.getElementById("season").innerHTML = `🌿 ${seasonText}  (δ ${declDeg.toFixed(1)}°)`;
    document.getElementById("terminator").innerHTML = `Терминатор: гражд. сумерки ${TERMINATOR_ELEVATION_DEG.toFixed(1)}° | EoT ${eotMin.toFixed(2)} мин | λ☉ ${subLonDeg}°`;
}

function updateModeUI() {
    const modeSpan = document.getElementById("modeLabel");
    if (manualMode) {
        modeSpan.innerHTML = "ручной режим (фикс. UTC)";
    } else {
        modeSpan.innerHTML = "реальное время (авто)";
    }
}

function animateSunTransition(targetTimestamp) {
    const oldSub = subsolarPoint(currentTimestamp);
    const oldDir = new THREE.Vector3();
    getSunDirectionFromSubsolar(oldSub.lat, oldSub.lon, oldDir);

    const newSub = subsolarPoint(targetTimestamp);
    const newDir = new THREE.Vector3();
    getSunDirectionFromSubsolar(newSub.lat, newSub.lon, newDir);

    sunAnimFrom.copy(oldDir);
    sunAnimTo.copy(newDir);

    sunAnimStart = performance.now();
    sunAnimActive = true;

    currentTimestamp = targetTimestamp;
}

function setCustomTime(utcDateObj) {
    if (!utcDateObj || isNaN(utcDateObj.getTime())) return false;
    manualMode = true;

    animateSunTransition(utcDateObj.getTime());

    updateInfoPanel();
    updateModeUI();
    return true;
}

function resetToRealTime() {
    manualMode = false;
    currentTimestamp = Date.now();
    updateSunAndShader();
    updateModeUI();
    const realDateForInput = new Date(currentTimestamp);
    const localISO = realDateForInput.toISOString().slice(0, 16);
    document.getElementById("customUtcInput").value = localISO;
}

function syncTimeIfNeeded() {
    if (!manualMode && !sunAnimActive) {
        const now = Date.now();
        if (Math.abs(now - currentTimestamp) > 150) {
            currentTimestamp = now;
            updateSunAndShader();
        }
    }
}

setInterval(() => {
    if (!manualMode && !sunAnimActive) {
        currentTimestamp = Date.now();
        updateSunAndShader();
    } else {
        updateInfoPanel();
    }
    updateModeUI();
}, 1000);

document.getElementById("applyUtcBtn").addEventListener("click", () => {
    const inputElem = document.getElementById("customUtcInput");
    let rawValue = inputElem.value;
    if (!rawValue) {
        const demoDate = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), 1, 0, 0));
        setCustomTime(demoDate);
        inputElem.value = demoDate.toISOString().slice(0, 16);
    } else {
        let utcDate;
        if (rawValue.includes('T')) {
            utcDate = new Date(rawValue + 'Z');
            if (isNaN(utcDate.getTime())) utcDate = new Date(rawValue);
        } else {
            utcDate = new Date(rawValue + 'T00:00:00Z');
        }
        if (!isNaN(utcDate.getTime())) {
            setCustomTime(utcDate);
        }
    }
});

document.getElementById("resetLiveBtn").addEventListener("click", () => {
    resetToRealTime();
});

function initInputField() {
    const nowUTC = new Date();
    const year = nowUTC.getUTCFullYear();
    const month = String(nowUTC.getUTCMonth() + 1).padStart(2, '0');
    const day = String(nowUTC.getUTCDate()).padStart(2, '0');
    const hours = String(nowUTC.getUTCHours()).padStart(2, '0');
    const minutes = String(nowUTC.getUTCMinutes()).padStart(2, '0');
    const defaultDateTime = `${year}-${month}-${day}T${hours}:${minutes}`;
    document.getElementById("customUtcInput").value = defaultDateTime;
}

function animate() {
    requestAnimationFrame(animate);
    syncTimeIfNeeded();

    if (sunAnimActive) {
        const t = Math.min(
            (performance.now() - sunAnimStart) / sunAnimDuration,
            1
        );
        const k = t * t * (3 - 2 * t);

        sunDirectionWorld.copy(sunAnimFrom).lerp(sunAnimTo, k).normalize();

        earthMaterial.uniforms.uSunDirection.value = sunDirectionWorld;
        sunLight.position.copy(sunDirectionWorld.clone().multiplyScalar(8));

        const distance = 15;
        const pos = sunDirectionWorld.clone().multiplyScalar(distance);
        sunObject.position.copy(pos);
        sunObject.lookAt(camera.position);

        if (t >= 1) {
            sunAnimActive = false;
        }
    }

    if (!manualMode && !sunAnimActive) {
        const sub = subsolarPoint(currentTimestamp);
        const newDir = new THREE.Vector3();
        getSunDirectionFromSubsolar(sub.lat, sub.lon, newDir);
        if (!sunDirectionWorld.equals(newDir)) {
            sunDirectionWorld.copy(newDir);
            earthMaterial.uniforms.uSunDirection.value = sunDirectionWorld;
            sunLight.position.copy(sunDirectionWorld.clone().multiplyScalar(8));
            updateSunObjectPosition();
        }
    } else {
        if (earthMaterial.uniforms.uSunDirection.value !== sunDirectionWorld) {
            earthMaterial.uniforms.uSunDirection.value = sunDirectionWorld;
        }
    }

    if (!sunAnimActive) {
        const time = Date.now() * 0.00005;
        sunObject.rotation.z = Math.sin(time) * 0.005;
        sunObject.rotation.x = Math.sin(time * 0.7 + 1) * 0.005;
    }

    controls.update();
    renderer.render(scene, camera);
}



async function initApp() {
    console.log('🚀 Инициализация приложения...');
    const citiesData = await loadCitiesFromDB();
    createCityMarkers(citiesData);
    initInputField();
    resetToRealTime();
    animate();

    console.log('✅ Приложение готово!');
    console.log(`📊 Терминатор: ${TERMINATOR_ELEVATION_DEG}° (гражданские сумерки + рефракция)`);
    console.log(`📍 Загружено городов: ${citiesData.length}`);
}

document.addEventListener('DOMContentLoaded', initApp);

window.addEventListener("resize", onWindowResize, false);
function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

setTimeout(() => {
    updateSunAndShader();
}, 100);

function starRotate() {
    stars.rotation.y += 0.0002;
    stars.rotation.x += 0.0001;
    requestAnimationFrame(starRotate);
}
starRotate();

console.log("Ready: Terminator angle = " + TERMINATOR_ELEVATION_DEG + "° (civil twilight + refraction)");