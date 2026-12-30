const { Router } = require('express')
const { drawingController } = require('../controllers')
const { authenticate, requirePermission, validateZod } = require('../middleware')
const { CreateDrawingFolderInput, UpdateDrawingFolderInput, CreateDrawingInput, UpdateDrawingInput } = require('../schemas')
const { config } = require('../config')

const router = Router()
router.use((req, res, next) => {
  if (config.features?.engineeringDrawings === false) {
    res.status(404).json({
      success: false,
      code: 'MODULE_DISABLED',
      message: 'This module is not enabled for this installation.',
    })
    return
  }
  next()
})
router.use(authenticate)

router.get('/tree', requirePermission('ENGINEERING_DRAWING_VIEW'), drawingController.folderTree)
router.get('/browse', requirePermission('ENGINEERING_DRAWING_VIEW'), drawingController.browse)
router.get('/search', requirePermission('ENGINEERING_DRAWING_VIEW'), drawingController.search)

router.post('/folders', requirePermission('ENGINEERING_DRAWING_CREATE'), validateZod(CreateDrawingFolderInput), drawingController.createFolder)
router.get('/folders/:id/summary', requirePermission('ENGINEERING_DRAWING_VIEW'), drawingController.folderSummary)
router.put('/folders/:id', requirePermission('ENGINEERING_DRAWING_EDIT'), validateZod(UpdateDrawingFolderInput), drawingController.updateFolder)
router.delete('/folders/:id', requirePermission('ENGINEERING_DRAWING_DELETE'), drawingController.deleteFolder)

router.post('/', requirePermission('ENGINEERING_DRAWING_CREATE'), validateZod(CreateDrawingInput), drawingController.createDrawing)
router.put('/:id', requirePermission('ENGINEERING_DRAWING_EDIT'), validateZod(UpdateDrawingInput), drawingController.updateDrawing)
router.delete('/:id', requirePermission('ENGINEERING_DRAWING_DELETE'), drawingController.deleteDrawing)

module.exports = router
