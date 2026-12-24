const { drawingService } = require('../services/drawing.service')
const { sendSuccess } = require('@aerospace/shared-utils')

class DrawingController {
  async folderTree(req, res, next) {
    try {
      const result = await drawingService.getFolderTree()
      sendSuccess(res, result, 'Drawing folders fetched')
    } catch (e) { next(e) }
  }

  async browse(req, res, next) {
    try {
      const result = await drawingService.browse(req.query.folderId)
      sendSuccess(res, result, 'Drawings fetched')
    } catch (e) { next(e) }
  }

  async search(req, res, next) {
    try {
      const result = await drawingService.searchDrawings(req.query.q)
      sendSuccess(res, result, 'Drawings searched')
    } catch (e) { next(e) }
  }

  async createFolder(req, res, next) {
    try {
      const result = await drawingService.createFolder(req.body, req.user)
      sendSuccess(res, result, 'Folder created', 201)
    } catch (e) { next(e) }
  }

  async updateFolder(req, res, next) {
    try {
      const result = await drawingService.updateFolder(req.params.id, req.body)
      sendSuccess(res, result, 'Folder updated')
    } catch (e) { next(e) }
  }

  async folderSummary(req, res, next) {
    try {
      const result = await drawingService.getFolderSummary(req.params.id)
      sendSuccess(res, result, 'Folder summary fetched')
    } catch (e) { next(e) }
  }

  async deleteFolder(req, res, next) {
    try {
      const result = await drawingService.deleteFolder(req.params.id)
      sendSuccess(res, result, 'Folder deleted')
    } catch (e) { next(e) }
  }

  async createDrawing(req, res, next) {
    try {
      const result = await drawingService.createDrawing(req.body, req.user)
      sendSuccess(res, result, 'Drawing uploaded', 201)
    } catch (e) { next(e) }
  }

  async updateDrawing(req, res, next) {
    try {
      const result = await drawingService.updateDrawing(req.params.id, req.body)
      sendSuccess(res, result, 'Drawing updated')
    } catch (e) { next(e) }
  }

  async deleteDrawing(req, res, next) {
    try {
      const result = await drawingService.deleteDrawing(req.params.id)
      sendSuccess(res, result, 'Drawing deleted')
    } catch (e) { next(e) }
  }
}

module.exports = { DrawingController, drawingController: new DrawingController() }
