/**
 * fileService.js
 * All file system operations go through this service.
 * Communicates with Electron main process via window.electronAPI.fs
 *
 * Prepared for AI agent integration (Step 2):
 * The AI agent will call these same methods via aiService → fileService.
 */

const api = window.electronAPI
import { collaborationService } from './collaborationService';
import { imageMimeFor } from '../utils/imageUtils';

export const fileService = {
  /**
   * Read directory tree recursively
   * @param {string} dirPath
   * @returns {Promise<FileNode[]>}
   */
  async readDir(dirPath) {
    if (collaborationService.roomId && !collaborationService.isHost) {
      return await collaborationService.requestFileTree();
    }
    return await api.fs.readDir(dirPath)
  },

  /**
   * Read file content as string
   * @param {string} filePath
   * @returns {Promise<{content: string, size: number}>}
   */
  async readFile(filePath) {
    if (collaborationService.roomId && !collaborationService.isHost) {
      return await collaborationService.requestFileContent(filePath);
    }
    return await api.fs.readFile(filePath)
  },

  /**
   * Read an image file as a data URL for the built-in image preview.
   * Works both locally and for files mirrored from the collaboration host.
   * @param {string} filePath
   * @returns {Promise<{dataUrl: string, mime: string, size: number}>}
   */
  async readImage(filePath) {
    if (collaborationService.roomId && !collaborationService.isHost) {
      const res = await collaborationService.requestFileContent(filePath);
      const dataUrl = res?.content || '';
      const comma = dataUrl.indexOf(',');
      const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
      const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
      const size = base64 ? Math.max(0, Math.floor((base64.length * 3) / 4) - padding) : 0;
      return { dataUrl, mime: imageMimeFor(filePath), size };
    }
    return await api.fs.readImage(filePath)
  },

  /**
   * Write content to file (creates if not exists)
   * @param {string} filePath
   * @param {string} content
   * @returns {Promise<{success: boolean}>}
   */
  async writeFile(filePath, content, options = {}) {
    if (collaborationService.roomId) {
      if (!collaborationService.isHost) {
        collaborationService.saveFile(filePath, content);
        return { success: true };
      } else {
        const result = await api.fs.writeFile(filePath, content, options);
        collaborationService.syncFileEdit(filePath, content);
        return result;
      }
    }
    return await api.fs.writeFile(filePath, content, options)
  },

  /**
   * Create a new empty file
   * @param {string} filePath
   * @returns {Promise<{success: boolean}>}
   */
  async createFile(filePath) {
    if (collaborationService.roomId && !collaborationService.isHost) {
      return await collaborationService.performFileAction('createFile', [filePath]);
    }
    return await api.fs.createFile(filePath)
  },

  /**
   * Create a new folder
   * @param {string} folderPath
   * @returns {Promise<{success: boolean}>}
   */
  async createFolder(folderPath) {
    if (collaborationService.roomId && !collaborationService.isHost) {
      return await collaborationService.performFileAction('createFolder', [folderPath]);
    }
    return await api.fs.createFolder(folderPath)
  },

  /**
   * Rename a file or folder
   * @param {string} oldPath
   * @param {string} newPath
   * @returns {Promise<{success: boolean}>}
   */
  async rename(oldPath, newPath) {
    if (collaborationService.roomId && !collaborationService.isHost) {
      return await collaborationService.performFileAction('rename', [oldPath, newPath]);
    }
    return await api.fs.rename(oldPath, newPath)
  },

  /**
   * Delete a file or folder
   * @param {string} targetPath
   * @param {boolean} isDir
   * @returns {Promise<{success: boolean}>}
   */
  async delete(targetPath, isDir) {
    if (collaborationService.roomId && !collaborationService.isHost) {
      return await collaborationService.performFileAction('delete', [targetPath, isDir]);
    }
    return await api.fs.delete(targetPath, isDir)
  },

  /**
   * Check if path exists
   * @param {string} targetPath
   * @returns {Promise<boolean>}
   */
  async exists(targetPath) {
    return await api.fs.exists(targetPath)
  },

  /**
   * Get file/folder stats
   * @param {string} targetPath
   * @returns {Promise<{isDirectory, isFile, size, mtime}>}
   */
  async stat(targetPath) {
    return await api.fs.stat(targetPath)
  },

  /**
   * Watch a directory for changes
   * @param {string} dirPath
   * @returns {Promise<void>}
   */
  async watchDir(dirPath) {
    return await api.fs.watchDir(dirPath)
  },

  /**
   * Stop watching a directory
   * @param {string} dirPath
   * @returns {Promise<void>}
   */
  async unwatchDir(dirPath) {
    return await api.fs.unwatchDir(dirPath)
  },

  /**
   * Register a callback for file system changes
   * @param {Function} callback - called with { type, path }
   */
  onFileChange(callback) {
    api.fs.onFileChange(callback)
  },
}
