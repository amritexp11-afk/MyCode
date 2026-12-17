let scene = null;
let camera = null;
let renderer = null;
let world = null;
let options = null;
let clock = null;
const objectsToUpdate = [];
let physicsMaterials = { default: null, ground: null, player: null };
// Controls / camera follow state
let cameraLocked = false;
let controlledCharacter = null; // THREE.Mesh
const movementState = { forward: false, back: false, turnLeft: false, turnRight: false, jump: false };
let yaw = 0;
let pitch = 0;
let cameraOffset = new THREE.Vector3(0, 3, 6);
const MOVE_SPEED = 5; // meters / second
const JUMP_SPEED = 12;
const YAW_SPEED = 2.5;
let pointerLocked = false;

class Options {
    constructor(
        isPhysicsEnabled = false,
        isShadowsEnabled = true,
        gravity = -9.82,
        realisticGraphics = true,
        sceneBackgroundColor = 0x202040,
        cameraType = 'perspective'
    ) {
        this.isPysicsEnabled = isPhysicsEnabled;
        this.isPhysicsEnabled = isPhysicsEnabled;
        this.isShadowsEnabled = isShadowsEnabled;
        this.Gravity = gravity;
        this.gravity = gravity;
        this.RealisticPhysics = isPhysicsEnabled && gravity !== 0;
        this.RealisticGraphics = realisticGraphics;
        this.SceneBackgroundColor = sceneBackgroundColor;
        this.CameraType = cameraType;
    }
}

function initScene(optionsInstance) {
    options = optionsInstance;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(options.SceneBackgroundColor || 0x202040);

    const width = window.innerWidth;
    const height = window.innerHeight;

    if (options.CameraType === 'orthographic') {
        const aspect = width / height;
        camera = new THREE.OrthographicCamera(-10 * aspect, 10 * aspect, 10, -10, 0.1, 1000);
    } else {
        camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
    }

    camera.position.set(8, 10, 12);
    camera.lookAt(0, 2, 0);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !!options.isShadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    window.addEventListener('resize', onWindowResize);
    addLights();

    if (options.isPysicsEnabled) {
        initPhysics();
    }

    createGround();

    clock = new THREE.Clock();

    return { scene, camera, renderer, world, options };
}

function addLights() {
    const ambient = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambient);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.9);
    directionalLight.position.set(10, 15, 10);
    directionalLight.castShadow = true;
    directionalLight.shadow.camera.left = -20;
    directionalLight.shadow.camera.right = 20;
    directionalLight.shadow.camera.top = 20;
    directionalLight.shadow.camera.bottom = -20;
    directionalLight.shadow.mapSize.set(2048, 2048);
    scene.add(directionalLight);
}

function initPhysics() {
    world = new CANNON.World();
    world.gravity.set(0, options.gravity ?? options.Gravity ?? -9.82, 0);
    world.broadphase = new CANNON.NaiveBroadphase();
    world.solver.iterations = 10;

    physicsMaterials.default = new CANNON.Material('defaultMaterial');
    physicsMaterials.ground = new CANNON.Material('groundMaterial');
    physicsMaterials.player = new CANNON.Material('playerMaterial');

    const defaultContact = new CANNON.ContactMaterial(physicsMaterials.default, physicsMaterials.default, {
        friction: 0.4,
        restitution: 0.0
    });
    const playerGroundContact = new CANNON.ContactMaterial(physicsMaterials.player, physicsMaterials.ground, {
        friction: 0.0,
        restitution: 0.0
    });
    const playerDefaultContact = new CANNON.ContactMaterial(physicsMaterials.player, physicsMaterials.default, {
        friction: 0.0,
        restitution: 0.0
    });
    world.addContactMaterial(defaultContact);
    world.addContactMaterial(playerGroundContact);
    world.addContactMaterial(playerDefaultContact);
}

function isGrounded(body, halfHeight = 0.5) {
    if (!body || !world) return false;
    const start = new CANNON.Vec3(body.position.x, body.position.y, body.position.z);
    const end = new CANNON.Vec3(body.position.x, body.position.y - (halfHeight + 0.15), body.position.z);
    const result = new CANNON.RaycastResult();
    world.raycastClosest(start, end, { skipBackfaces: true }, result);
    return result.hasHit;
}

function enableControls(mesh, lockCamera = true) {
    controlledCharacter = mesh;
    cameraLocked = !!lockCamera;

    function onKey(e) {
        const down = e.type === 'keydown';
        switch (e.code) {
            case 'KeyW': movementState.forward = down; break;
            case 'KeyS': movementState.back = down; break;
            case 'KeyA': movementState.turnLeft = down; break;
            case 'KeyD': movementState.turnRight = down; break;
            case 'Space': if (down) movementState.jump = true; break;
        }
    }

    function onKeyUp(e) { onKey(e); }

    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);

    // Pointer lock to control camera yaw/pitch
    function onPointerLockChange() { pointerLocked = !!document.pointerLockElement; }
    function onMouseMove(e) {
        if (!pointerLocked) return;
        const movementX = e.movementX || e.mozMovementX || e.webkitMovementX || 0;
        const movementY = e.movementY || e.mozMovementY || e.webkitMovementY || 0;
        yaw -= movementX * 0.0025;
        pitch -= movementY * 0.0025;
        pitch = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, pitch));
    }

    document.addEventListener('pointerlockchange', onPointerLockChange, false);
    document.addEventListener('mousemove', onMouseMove, false);

    // click to lock pointer
    renderer && renderer.domElement && renderer.domElement.addEventListener('click', () => {
        if (document.pointerLockElement !== renderer.domElement) {
            renderer.domElement.requestPointerLock?.();
        }
    });
}

function setCameraLocked(lock) {
    cameraLocked = !!lock;
}

function createGround(size = { x: 50, y: 1, z: 50 }, color = 0x444444) {
    const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
    const material = new THREE.MeshStandardMaterial({ color, metalness: 0.2, roughness: 0.8 });
    const ground = new THREE.Mesh(geometry, material);
    ground.receiveShadow = true;
    ground.position.set(0, -size.y / 2, 0);
    scene.add(ground);

    if (options.isPysicsEnabled) {
        const groundShape = new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2));
        const groundBody = new CANNON.Body({ mass: 0, shape: groundShape, material: new CANNON.Material({ friction: 0.8, restitution: 0.2 }) });
        groundBody.position.set(0, -size.y / 2, 0);
        world.addBody(groundBody);
    }
}

function addPhysicBody(mesh, body) {
    objectsToUpdate.push({ mesh, body });
    mesh.userData.physicsBody = body;
}

function AddBlock(
    position,
    size,
    rotation = { x: 0, y: 0, z: 0 },
    friction = 0.3,
    mass = 1,
    velocityDirection = { x: 0, y: 0, z: 0 },
    velocityStrength = 0,
    materialColor = 0x888888,
    materialMetalness = 0.2,
    transparency = 1
) {
    const { x, y, z } = size;
    const geometry = new THREE.BoxGeometry(x, y, z);
    const material = new THREE.MeshStandardMaterial({ color: materialColor, metalness: materialMetalness, transparent: transparency < 1, opacity: transparency });
    const block = new THREE.Mesh(geometry, material);
    block.position.set(position.x, position.y, position.z);
    block.rotation.set(rotation.x, rotation.y, rotation.z);
    block.castShadow = true;
    block.receiveShadow = true;
    scene.add(block);

    if (options?.isPysicsEnabled && typeof mass === 'number') {
        const boxShape = new CANNON.Box(new CANNON.Vec3(x / 2, y / 2, z / 2));
        const body = new CANNON.Body({ mass, shape: boxShape, material: physicsMaterials.default });
        body.position.set(position.x, position.y, position.z);
        body.quaternion.setFromEuler(rotation.x, rotation.y, rotation.z, 'XYZ');
        body.velocity.set(velocityDirection.x * velocityStrength, velocityDirection.y * velocityStrength, velocityDirection.z * velocityStrength);
        world.addBody(body);
        block.userData.halfHeight = y / 2;
        addPhysicBody(block, body);
    }

    return block;
}

function addCharacter(
    position,
    size,
    rotation = { x: 0, y: 0, z: 0 },
    friction = 0.0,
    mass = 1,
    velocityDirection = { x: 0, y: 0, z: 0 },
    velocityStrength = 0,
    materialColor = 0x3399ff,
    materialMetalness = 0.1,
    transparency = 1
) {
    const character = AddBlock(position, size, rotation, friction, mass, velocityDirection, velocityStrength, materialColor, materialMetalness, transparency);
    character.name = 'Character';

    if (options?.isPysicsEnabled && character.userData && character.userData.physicsBody) {
        const body = character.userData.physicsBody;
        body.material = physicsMaterials.player;
        body.fixedRotation = true;
        if (body.angularFactor) {
            body.angularFactor.set(0, 0, 0);
        } else {
            body.angularFactor = new CANNON.Vec3(0, 0, 0);
        }
        if (body.angularVelocity) {
            body.angularVelocity.set(0, 0, 0);
        }
        body.linearDamping = 0.9;
        body.angularDamping = 1;
        body.collisionResponse = true;
        if (typeof body.updateMassProperties === 'function') {
            body.updateMassProperties();
        }
    }

    return character;
}

function animateWorld() {
    requestAnimationFrame(animateWorld);
    const deltaTime = clock && clock.getDelta ? clock.getDelta() : 1 / 60;

    if (options && options.isPysicsEnabled && world) {
        // apply movement to controlled character (physics)
        if (controlledCharacter && controlledCharacter.userData && controlledCharacter.userData.physicsBody) {
            const body = controlledCharacter.userData.physicsBody;
            const halfY = controlledCharacter.userData && controlledCharacter.userData.halfHeight ? controlledCharacter.userData.halfHeight : 0.5;

            if (movementState.turnLeft) {
                yaw += YAW_SPEED * deltaTime;
            }
            if (movementState.turnRight) {
                yaw -= YAW_SPEED * deltaTime;
            }

            const forwardX = Math.sin(yaw);
            const forwardZ = Math.cos(yaw);
            let vx = 0, vz = 0;
            if (movementState.forward) { vx += forwardX; vz += forwardZ; }
            if (movementState.back) { vx -= forwardX; vz -= forwardZ; }

            const len = Math.sqrt(vx * vx + vz * vz);
            if (len > 0.001) {
                vx = (vx / len) * MOVE_SPEED;
                vz = (vz / len) * MOVE_SPEED;
            }

            const vy = body.velocity.y;
            body.velocity.set(vx, vy, vz);

            if (movementState.jump) {
                if (isGrounded(body, halfY)) {
                    body.velocity.y = JUMP_SPEED;
                }
                movementState.jump = false;
            }

            body.quaternion.setFromEuler(0, yaw, 0, 'XYZ');
            controlledCharacter.rotation.y = yaw;
        }

        world.step(1 / 60, deltaTime, 3);
        for (const entry of objectsToUpdate) {
            entry.mesh.position.copy(entry.body.position);
            entry.mesh.quaternion.copy(entry.body.quaternion);
        }
    } else {
        // non-physics controlled movement
        if (controlledCharacter) {
            if (movementState.turnLeft) {
                yaw += YAW_SPEED * deltaTime;
            }
            if (movementState.turnRight) {
                yaw -= YAW_SPEED * deltaTime;
            }

            let moveZ = 0;
            if (movementState.forward) moveZ -= MOVE_SPEED * deltaTime;
            if (movementState.back) moveZ += MOVE_SPEED * deltaTime;

            const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
            const worldDX = moveZ * sinY;
            const worldDZ = moveZ * cosY;
            controlledCharacter.position.x += worldDX;
            controlledCharacter.position.z += worldDZ;
            if (movementState.jump) {
                controlledCharacter.position.y += JUMP_SPEED * deltaTime;
                movementState.jump = false;
            }

            controlledCharacter.rotation.y = yaw;
        }
    }

    // camera follow when locked
    if (cameraLocked && controlledCharacter && camera) {
        const targetPos = controlledCharacter.position.clone();
        const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
        const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
        const offset = new THREE.Vector3();
        offset.x = cameraOffset.x * cosY * cosP + cameraOffset.z * -sinY * cosP + cameraOffset.y * -sinP;
        offset.y = cameraOffset.x * sinP + cameraOffset.y * cosP;
        offset.z = cameraOffset.x * sinY * cosP + cameraOffset.z * cosY * cosP + cameraOffset.y * -sinP;
        camera.position.copy(targetPos.clone().add(offset));
        camera.lookAt(targetPos);
    }

    if (renderer && scene && camera) {
        renderer.render(scene, camera);
    }
}

function onWindowResize() {
    if (!renderer || !camera) {
        return;
    }
    const width = window.innerWidth;
    const height = window.innerHeight;

    renderer.setSize(width, height);

    if (camera.type === 'PerspectiveCamera') {
        camera.aspect = width / height;
    } else if (camera.type === 'OrthographicCamera') {
        const aspect = width / height;
        camera.left = -10 * aspect;
        camera.right = 10 * aspect;
    }

    camera.updateProjectionMatrix();
}

window.Options = Options;
window.initScene = initScene;
window.AddBlock = AddBlock;
window.addCharacter = addCharacter;
window.animateWorld = animateWorld;
window.enableControls = enableControls;
window.setCameraLocked = setCameraLocked;
window.My3DWorldSetup = {
    Options,
    initScene,
    AddBlock,
    addCharacter,
    animateWorld,
    enableControls,
    setCameraLocked
};
