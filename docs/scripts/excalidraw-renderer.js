import { exportToBlob } from "@excalidraw/excalidraw";

// Runs in a local browser: the CLI supplies the scene, never a remote service.
window.renderExcalidraw = async (scene, dark) => {
    const blob = await exportToBlob({
        elements: scene.elements.filter(element => !element.isDeleted),
        files: scene.files ?? {},
        appState: {
            ...scene.appState,
            exportBackground: true,
            exportWithDarkMode: dark,
            viewBackgroundColor: scene.appState?.viewBackgroundColor ?? "#ffffff"
        },
        mimeType: "image/png",
        exportPadding: 24
    });
    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
    return dataUrl.split(",", 2)[1];
};
