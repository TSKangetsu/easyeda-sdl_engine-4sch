import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';

async function main() {
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();
  console.log('Session:', session.sessionId, session.title);

  const res = await bridge.invoke(session.sessionId, `
    // 1. Check current project
    let currentProj = await eda.dmt_Project.getCurrentProjectInfo();
    console.log('Current project info:', currentProj);

    let projUuid = currentProj ? currentProj.uuid : null;

    if (!projUuid) {
      console.log('No project open. Creating RV1126 Debug Board in Personal workspace...');
      projUuid = await eda.dmt_Project.createProject(
        'RV1126最小系统调试板',
        'rv1126-debug-board',
        undefined,
        undefined,
        'RV1126 最小系统调试板 (RV1126 + RK809-2 + LPDDR4 + eMMC)'
      );
      console.log('Created project UUID:', projUuid);
      await new Promise(r => setTimeout(r, 1500));
      
      const opened = await eda.dmt_Project.openProject(projUuid);
      console.log('Opened project:', opened);
      await eda.dmt_Project.waitForReady(projUuid, 30000);
      currentProj = await eda.dmt_Project.getCurrentProjectInfo();
    }

    // 2. Check boards
    let boards = await eda.dmt_Board.getAllBoardsInfo();
    console.log('Boards info:', boards);

    if (!boards || boards.length === 0) {
      console.log('Creating initial board with schematic and PCB...');
      const boardName = await eda.dmt_Board.createBoard();
      console.log('Created board:', boardName);
      await new Promise(r => setTimeout(r, 1500));
      boards = await eda.dmt_Board.getAllBoardsInfo();
    }

    const currentBoard = await eda.dmt_Board.getCurrentBoardInfo();
    const allPages = await eda.dmt_Schematic.getAllSchematicPagesInfo();

    return {
      project: currentProj,
      boards,
      currentBoard,
      allPages
    };
  `);

  console.log('Result:', JSON.stringify(res, null, 2));
}

main().catch(console.error);
