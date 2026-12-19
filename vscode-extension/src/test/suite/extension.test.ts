import assert from 'node:assert';
import path from 'node:path';
import * as vscode from 'vscode';
import { PlenoviewSession } from '../../plenoviewSession';
import { VSCODE_BRIDGE_CHANNEL, type VscodeBridgeExtensionMessage } from '../../protocol';
import { UriGrantStore } from '../../uriGrants';

suite('Plenoview extension', () => {
  test('registers Plenoview commands', async () => {
    const extension = vscode.extensions.getExtension('elerac.plenoview-vscode');
    assert.ok(extension);
    await extension.activate();

    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('plenoview.openFile'));
    assert.ok(commands.includes('plenoview.openFolder'));
    assert.ok(commands.includes('plenoview.exportImage'));
  });

  test('opens an EXR with the custom editor', async () => {
    const fixture = vscode.Uri.file(path.resolve(__dirname, '..', '..', '..', '..', 'public', 'cbox_rgb.exr'));

    await vscode.commands.executeCommand('vscode.openWith', fixture, 'plenoview.exrViewer');
    await waitFor(() => {
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      return tab?.input instanceof vscode.TabInputCustom &&
        tab.input.viewType === 'plenoview.exrViewer' &&
        tab.input.uri.toString() === fixture.toString();
    });

    await vscode.commands.executeCommand('plenoview.viewImage');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });

  test('delivers initial files before requests made before and during webview startup', async () => {
    const { session, ready, delivered } = await createStartupSession();
    try {
      await session.postOpenUris([vscode.Uri.file('/second.exr')]);
      session.postDesktopCommand('viewerModeImage');
      assert.strictEqual(delivered.length, 0);

      ready();
      // The initial file grant has not resolved yet.
      session.postDesktopCommand('openFolder');
      await waitFor(() => delivered.length === 4);
      await session.postOpenUris([vscode.Uri.file('/third.exr')]);
      assert.deepStrictEqual(delivered, ['first.exr', 'second.exr', 'viewerModeImage', 'openFolder', 'third.exr']);
    } finally {
      session.dispose();
    }
  });

  test('drops pending startup requests if the panel closes during file resolution', async () => {
    const { session, ready, delivered } = await createStartupSession();
    session.postDesktopCommand('openFile');
    ready();
    session.dispose();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepStrictEqual(delivered, []);
  });
});

async function createStartupSession() {
  const extension = vscode.extensions.getExtension('elerac.plenoview-vscode');
  assert.ok(extension);
  const incoming = new vscode.EventEmitter<unknown>();
  const delivered: string[] = [];
  const webview: vscode.Webview = {
    options: {},
    html: '',
    cspSource: 'https://example.com',
    asWebviewUri: (uri) => uri,
    onDidReceiveMessage: incoming.event,
    postMessage: async (message: VscodeBridgeExtensionMessage) => {
      if (message.type === 'openEntries') {
        delivered.push(...message.entries.map((entry) => entry.filename));
      } else if (message.type === 'desktopCommand') {
        delivered.push(message.commandId);
      }
      return true;
    }
  };
  const grants = new UriGrantStore();
  grants.createEntries = async (uris) => uris.map((uri) => ({
    grantId: uri.path, path: uri.path, filename: path.basename(uri.path), fileSizeBytes: 1
  }));
  const session = new PlenoviewSession({
    context: { extensionUri: extension.extensionUri } as vscode.ExtensionContext,
    host: { webview },
    grants,
    initialUris: [vscode.Uri.file('/first.exr')],
    onDidDispose: () => incoming.dispose()
  });
  await session.initialize();
  return {
    session,
    delivered,
    ready: () => incoming.fire({ channel: VSCODE_BRIDGE_CHANNEL, type: 'ready' })
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for VS Code condition.');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
