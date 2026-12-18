// Function to install a single package
async function qwebrInstallRPackage(packageName) {
  await mainWebR.evalRVoid(`webr::install('${packageName}');`);
}

// Function to load a single package
async function qwebrLoadRPackage(packageName) {
  await mainWebR.evalRVoid(`require('${packageName}', quietly = TRUE)`);
}

// Generic function to process R packages
async function qwebrProcessRPackagesWithStatus(packages, processType, displayStatusMessageUpdate = true) {
  // Switch between contexts
  const messagePrefix = processType === 'install' ? 'Installing' : 'Loading';

  // Modify button state
  qwebrSetInteractiveButtonState(`🟡 ${messagePrefix} package ...`, false);

  // Iterate over packages
  for (let i = 0; i < packages.length; i++) {
    const activePackage = packages[i];
    const formattedMessage = `${messagePrefix} package ${i + 1} out of ${packages.length}: ${activePackage}`;

    // Display the update in header
    if (displayStatusMessageUpdate) {
      qwebrUpdateStatusHeader(formattedMessage);
    }

    // Display the update in non-active areas
    qwebrUpdateStatusMessage(formattedMessage);

    // Run package installation
    if (processType === 'install') {
      await qwebrInstallRPackage(activePackage);
    } else {
      await qwebrLoadRPackage(activePackage);
    }
  }

  // Clean slate
  if (processType === 'load') {
    await mainWebR.flush();
  }
}

// Display initialization failures instead of leaving the status spinner running
function qwebrShowInitializationError(error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[webR] Initialization failed:', error);

  if (globalThis.qwebrStartupMessage) {
    qwebrStartupMessage.textContent = `🟥 webR failed to load: ${message}`;
  }
  if (typeof qwebrUpdateStatusMessage === 'function') {
    qwebrUpdateStatusMessage('webR failed to load; see the browser console.');
  }
  if (typeof qwebrSetInteractiveButtonState === 'function') {
    qwebrSetInteractiveButtonState('🟥 webR failed to load', false);
  }
}

async function qwebrInitializeWebR() {
  const initTimeoutMs = 120000;
  if (qwebrShowStartupMessage && typeof qwebrUpdateStatusHeader === 'function') {
    qwebrUpdateStatusHeader('Loading webR engine...');
  }

  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`Timed out after ${initTimeoutMs / 1000} s loading webR from ${qwebrCustomizedWebROptions.baseURL}. Check the network connection, then reload.`));
    }, initTimeoutMs);
  });

  let webRModule;
  try {
    webRModule = await Promise.race([
      import(qwebrCustomizedWebROptions.baseURL + "webr.mjs"),
      timeoutPromise
    ]);

    globalThis.mainWebR = new webRModule.WebR(qwebrCustomizedWebROptions);

    if (qwebrShowStartupMessage && typeof qwebrUpdateStatusHeader === 'function') {
      qwebrUpdateStatusHeader('Starting R...');
    }
    await Promise.race([mainWebR.init(), timeoutPromise]);
  } finally {
    clearTimeout(timeoutId);
  }

  // Setup a shelter
  globalThis.mainWebRCodeShelter = await new mainWebR.Shelter();

  // Setup a pager to allow processing help documentation
  await mainWebR.evalRVoid('webr::pager_install()');

  // Setup a viewer to allow processing htmlwidgets.
  // This might not be available in old webr version
  await mainWebR.evalRVoid('try({ webr::viewer_install() })');

  // Override the existing install.packages() to use webr::install()
  await mainWebR.evalRVoid('webr::shim_install()');

  // Specify the repositories to pull from
  // Note: webR does not use the `repos` option, but instead uses `webr_pkg_repos`
  // inside of `install()`. However, other R functions still pull from `repos`.
  await mainWebR.evalRVoid(`
    options(
      webr_pkg_repos = c(${qwebrPackageRepoURLS.map(repoURL => `'${repoURL}'`).join(',')}),
      repos = c(${qwebrPackageRepoURLS.map(repoURL => `'${repoURL}'`).join(',')})
    )
  `);

  // Check to see if any packages need to be installed
  if (qwebrSetupRPackages) {
    // Obtain only a unique list of packages
    const uniqueRPackageList = Array.from(new Set(qwebrInstallRPackagesList));

    // Install R packages one at a time (either silently or with a status update)
    await qwebrProcessRPackagesWithStatus(uniqueRPackageList, 'install', qwebrShowStartupMessage);

    if (qwebrAutoloadRPackages) {
      // Load R packages one at a time (either silently or with a status update)
      await qwebrProcessRPackagesWithStatus(uniqueRPackageList, 'load', qwebrShowStartupMessage);
    }
  }
}

// Start a timer
const initializeWebRTimerStart = performance.now();

globalThis.qwebrInstance = qwebrInitializeWebR().catch((error) => {
  qwebrShowInitializationError(error);
  throw error;
});

// Stop timer
const initializeWebRTimerEnd = performance.now();
