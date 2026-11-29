function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

var writeC;
const serviceUuid = '09b600a0-3e42-41fc-b474-e9c0c8f0c801';
const notificationUuid = '09b600b0-3e42-41fc-b474-e9c0c8f0c801';
const writeUuid = '09b600b1-3e42-41fc-b474-e9c0c8f0c801';
var currentStep = -1;

const fromHexString = (hexString) =>
  new Uint8Array(
    hexString
      .replace(/\s+/g, '')
      .match(/.{1,2}/g)
      .map((byte) => parseInt(byte, 16))
  );

const INITIAL_COMMANDS = [
  '222001',
  '222001',
  '222001',
  '222001',
  '27420f4444001f00',
  '27420f4444001802',
  '27420f4444001f00',
  '27420f4444001802',
];

async function writeHex(hex) {
  const data = fromHexString(hex);
  if (writeC.properties.writeWithoutResponse) {
    await writeC.writeValueWithoutResponse(data);
  } else {
    await writeC.writeValue(data);
  }
}

async function connectWithRetry(device, maxAttempts = 3, retryDelayMs = 500) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await device.gatt.connect();
    } catch (error) {
      const isRetryable = error && error.name === 'NetworkError';
      if (!isRetryable || attempt === maxAttempts) {
        throw error;
      }
      console.warn(
        `GATT connect attempt ${attempt}/${maxAttempts} failed (${error.message}); retrying in ${retryDelayMs}ms...`
      );
      await sleep(retryDelayMs);
    }
  }
}

function logDisconnect() {
  console.warn(`GATT server disconnected at ${new Date().toISOString()}`);
}

document.getElementById('connect-button').addEventListener('click', async function () {
  try {
    // Prefer a name filter when possible; fall back to acceptAllDevices for
    // browsers that no longer surface the DROID advertisement reliably.
    let device;
    try {
      device = await navigator.bluetooth.requestDevice({
        optionalServices: [serviceUuid],
        filters: [{ name: 'DROID' }],
      });
    } catch (filterError) {
      console.log('Name filter failed, falling back to acceptAllDevices:', filterError);
      device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [serviceUuid],
      });
    }

    console.log(`Selected device: ${device.name || '(unnamed)'} (${device.id})`);
    device.removeEventListener('gattserverdisconnected', logDisconnect);
    device.addEventListener('gattserverdisconnected', logDisconnect);

    console.log('Connecting to GATT Service...');
    progressStep();
    const server = await connectWithRetry(device);

    console.log('Getting Droid...');
    progressStep();
    const service = await server.getPrimaryService(serviceUuid);

    console.log('Getting Characteristics...');
    progressStep();
    const characteristics = await service.getCharacteristics();

    const notifyChar = characteristics.find((c) => c.uuid === notificationUuid);
    const writeChar = characteristics.find((c) => c.uuid === writeUuid);

    if (notifyChar) {
      await handleNotificationCharacteristic(notifyChar);
    }

    if (writeChar) {
      writeC = writeChar;
      await initialWrites();
    } else {
      throw new Error('Write characteristic not found');
    }
  } catch (error) {
    console.log('Argh! ' + error);
    clearProgress();
    setErrorText(error);
  }
});

async function initialWrites() {
  // Send the initial wake/handshake immediately after connecting so the droid
  // or OS BLE stack does not drop an idle link before the first write.
  for (const command of INITIAL_COMMANDS) {
    await writeHex(command);
    await sleep(500);
  }
  await sleep(1000);
  return writeC;
}

async function handleNotificationCharacteristic(c) {
  c = await c.startNotifications();
  return c.addEventListener(
    'characteristicvaluechanged',
    handleCharacteristicValueChanged
  );
}

function handleCharacteristicValueChanged(event) {
  var value = event.target.value;
  console.log('Received ' + JSON.stringify(value));
  progressStep();
}

var time = Math.random();

function progressStep() {
  currentStep++;
  clearErrorText();
  if (document.getElementsByClassName('status-light')[currentStep]) {
    const currentStepItem = document.getElementsByClassName('status-light')[currentStep];
    currentStepItem.classList.add('status-light-active');
    currentStepItem.style.setProperty('--animation-time', time + 's');
  }
}

function clearProgress() {
  currentStep = -1;
  var list = document.getElementsByClassName('status-light');

  for (let light of list) {
    light.classList.remove('status-light-active');
  }
}

function setErrorText(error) {
  const detail = error && error.message ? `: ${error.message}` : '...';
  document.getElementById('error-text').textContent = `Error connecting to droid${detail}`;
}

function clearErrorText() {
  document.getElementById('error-text').textContent = '';
}
