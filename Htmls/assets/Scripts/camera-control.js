(function () {
    function CameraController(options = {}) {
        const config = {
            camera: null,
            target: null,
            scene: null,
            getYaw: () => 0,
            height: 7,
            distance: 20,
            smoothing: 0.1,
            lookAtY: 1.5,
            domElement: null,
            initialYaw: 0,
            initialPitch: 0.18,
            minPitch: -1.1,
            maxPitch: 1.2,
            minDistance: 6,
            maxDistance: 35,
            invertY: false,
            ...options
        };

        const tempTarget = new THREE.Vector3();
        const tempLookAt = new THREE.Vector3();
        const raycaster = new THREE.Raycaster();
        const state = {
            yaw: Number(config.initialYaw) || 0,
            pitch: Number(config.initialPitch) || 0.18,
            distance: Number(config.distance) || 20,
            targetYaw: Number(config.initialYaw) || 0,
            targetPitch: Number(config.initialPitch) || 0.18,
            targetDistance: Number(config.distance) || 20,
            yawVelocity: 0,
            pitchVelocity: 0,
            distanceVelocity: 0,
            dragging: false,
            lastX: 0,
            lastY: 0,
            pointerId: null,
            active: false
        };

        function clamp(value, min, max) {
            return Math.min(max, Math.max(min, value));
        }

        function getRaycastTargets() {
            if (!config.scene) return [];
            const targets = [];
            config.scene.traverse((obj) => {
                if (obj.isMesh && obj !== config.target && obj !== (config.target && config.target.parent)) {
                    targets.push(obj);
                }
            });
            return targets;
        }

        function resolveCameraDistance(targetPos) {
            const playerForward = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
            const desired = playerForward.clone().multiplyScalar(-state.distance);
            desired.y = Math.sin(state.pitch) * state.distance;
            const candidatePos = targetPos.clone().add(desired);
            const obstacles = getRaycastTargets();

            if (!obstacles.length) return candidatePos;

            raycaster.set(targetPos, desired.clone().normalize());
            const hits = raycaster.intersectObjects(obstacles, false);
            if (!hits.length) return candidatePos;

            const closest = hits[0];
            const maxDistance = Math.max(config.minDistance, closest.distance - 0.75);
            if (closest.distance < desired.length() && closest.distance > 0) {
                state.distance = Math.min(state.distance, maxDistance);
                state.targetDistance = Math.min(state.targetDistance, maxDistance);
            }

            return candidatePos;
        }

        const element = config.domElement || document.body;
        const keys = {};

        element.addEventListener('contextmenu', (event) => {
            event.preventDefault();
        });

        element.addEventListener('pointerdown', (event) => {
            if (event.pointerType === 'mouse' && event.button !== 2) return;
            state.active = true;
            state.pointerId = event.pointerId;
            state.lastX = event.clientX;
            state.lastY = event.clientY;
            state.dragging = true;
            event.preventDefault();
        });

        window.addEventListener('pointermove', (event) => {
            if (!state.active || event.pointerId !== state.pointerId) return;
            const dx = event.clientX - state.lastX;
            const dy = event.clientY - state.lastY;
            state.lastX = event.clientX;
            state.lastY = event.clientY;
            state.targetYaw -= dx * 0.006;
            const yFactor = config.invertY ? 1 : -1;
            state.targetPitch = clamp(state.targetPitch + yFactor * dy * 0.004, config.minPitch, config.maxPitch);
        });

        function releasePointer() {
            state.active = false;
            state.pointerId = null;
            state.dragging = false;
        }

        window.addEventListener('pointerup', releasePointer);
        window.addEventListener('pointercancel', releasePointer);

        element.addEventListener('wheel', (event) => {
            event.preventDefault();
            state.targetDistance = clamp(state.targetDistance + event.deltaY * 0.01, config.minDistance, config.maxDistance);
        }, { passive: false });

        window.addEventListener('keydown', (event) => {
            const key = event.key.toLowerCase();
            if (key === 'i' || key === 'o') keys[key] = true;
        });

        window.addEventListener('keyup', (event) => {
            const key = event.key.toLowerCase();
            if (key === 'i' || key === 'o') keys[key] = false;
        });

        return {
            update() {
                if (!config.camera || !config.target) return;

                if (!state.dragging) {
                    const followYaw = Number(config.getYaw()) || 0;
                    state.targetYaw = followYaw;
                }

                if (keys.i) state.targetDistance = clamp(state.targetDistance - 0.6, config.minDistance, config.maxDistance);
                if (keys.o) state.targetDistance = clamp(state.targetDistance + 0.6, config.minDistance, config.maxDistance);

                state.yawVelocity += (state.targetYaw - state.yaw) * 0.14;
                state.pitchVelocity += (state.targetPitch - state.pitch) * 0.14;
                state.distanceVelocity += (state.targetDistance - state.distance) * 0.18;
                state.yawVelocity *= 0.82;
                state.pitchVelocity *= 0.82;
                state.distanceVelocity *= 0.8;
                state.yaw += state.yawVelocity;
                state.pitch += state.pitchVelocity;
                state.distance += state.distanceVelocity;
                state.yaw = ((state.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
                state.pitch = clamp(state.pitch, config.minPitch, config.maxPitch);
                state.distance = clamp(state.distance, config.minDistance, config.maxDistance);

                tempTarget.copy(config.target.position);
                tempTarget.y += config.lookAtY;

                const playerForward = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
                const desiredOffset = playerForward.clone().multiplyScalar(-state.distance);
                desiredOffset.y = Math.sin(state.pitch) * state.distance;

                const candidate = tempTarget.clone().add(desiredOffset);
                const adjusted = resolveCameraDistance(tempTarget.clone()) || candidate;
                config.camera.position.lerp(adjusted, config.smoothing);
                config.camera.lookAt(tempTarget);
            }
        };
    }

    window.CameraController = CameraController;
})();
