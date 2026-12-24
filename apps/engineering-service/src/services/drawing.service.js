const path = require('path')
const { Op, fn, col, where: sqlWhere } = require('sequelize')
const { sequelize, DrawingFolder, Drawing } = require('../models')
const { AppError, NotFoundError } = require('@aerospace/shared-utils')

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.dwg', '.dxf', '.step', '.stp', '.igs', '.iges', '.stl',
  '.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff',
])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function normalizeName(value, label = 'Name') {
  if (typeof value !== 'string') throw new AppError(400, `${label} is required`)
  const name = value.trim()
  if (!name) throw new AppError(400, `${label} is required`)
  if (name.length > 200) throw new AppError(400, `${label} must be 200 characters or fewer`)
  if (/[\\/\u0000-\u001f]/.test(name)) throw new AppError(400, `${label} cannot contain slashes or control characters`)
  return name
}

function normalizeOptional(value) {
  if (value === undefined || value === null) return null
  const trimmed = String(value).trim()
  return trimmed || null
}

function deriveExtension(originalName) {
  const extension = path.extname(String(originalName || '')).toLowerCase()
  if (!extension) return ''
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new AppError(400, `Unsupported drawing format "${extension}". Allowed formats: ${[...ALLOWED_EXTENSIONS].join(', ')}`)
  }
  return extension
}

function normalizeDrawingName(value, extension) {
  let name = normalizeName(value, 'Drawing name')
  if (extension && name.toLowerCase().endsWith(extension.toLowerCase())) {
    name = name.slice(0, -extension.length).trim()
  }
  if (!name) throw new AppError(400, 'Drawing name is required')
  return name
}

function serializeFolder(folder) {
  const plain = folder.toJSON ? folder.toJSON() : folder
  return {
    id: plain.id,
    name: plain.name,
    parentId: plain.parentId || null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  }
}

function serializeDrawing(drawing) {
  const plain = drawing.toJSON ? drawing.toJSON() : drawing
  return {
    id: plain.id,
    folderId: plain.folderId || null,
    name: plain.name,
    extension: plain.extension || '',
    fileName: `${plain.name}${plain.extension || ''}`,
    fileKey: plain.fileKey,
    url: plain.url,
    mimetype: plain.mimetype || null,
    size: plain.size != null ? Number(plain.size) : null,
    drawingNo: plain.drawingNo || null,
    revision: plain.revision || null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  }
}

function buildBreadcrumbs(folderId, folderMap) {
  const chain = []
  const seen = new Set()
  let currentId = folderId
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId)
    const folder = folderMap.get(currentId)
    if (!folder) break
    chain.unshift({ id: folder.id, name: folder.name })
    currentId = folder.parentId
  }
  return chain
}

function buildFolderPath(folderId, folderMap) {
  return buildBreadcrumbs(folderId, folderMap).map((crumb) => crumb.name).join(' / ')
}

function collectSubtreeFolderIds(rootId, folders) {
  const ids = new Set([rootId])
  let added = true
  while (added) {
    added = false
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id)
        added = true
      }
    }
  }
  return [...ids]
}

async function assertUniqueFolderName(name, parentId, excludeId = null) {
  const clauses = [
    parentId ? { parentId } : { parentId: { [Op.is]: null } },
    sqlWhere(fn('lower', col('name')), name.toLowerCase()),
  ]
  if (excludeId) clauses.push({ id: { [Op.ne]: excludeId } })
  const hit = await DrawingFolder.findOne({ where: { [Op.and]: clauses }, attributes: ['id'] })
  if (hit) throw new AppError(400, `A folder named "${name}" already exists here`)
}

async function assertUniqueDrawingName(name, extension, folderId, excludeId = null) {
  const clauses = [
    folderId ? { folderId } : { folderId: { [Op.is]: null } },
    sqlWhere(fn('lower', col('name')), name.toLowerCase()),
    sqlWhere(fn('lower', col('extension')), String(extension || '').toLowerCase()),
  ]
  if (excludeId) clauses.push({ id: { [Op.ne]: excludeId } })
  const hit = await Drawing.findOne({ where: { [Op.and]: clauses }, attributes: ['id'] })
  if (hit) throw new AppError(400, `A drawing named "${name}${extension || ''}" already exists in this folder`)
}

class DrawingService {
  parseFolderId(raw) {
    if (raw === undefined || raw === null || raw === '' || raw === 'root' || raw === 'null') return null
    const value = String(raw)
    if (!UUID_RE.test(value)) throw new AppError(400, 'Invalid folder id')
    return value
  }

  async findFolder(id) {
    const folder = await DrawingFolder.findByPk(id)
    if (!folder) throw new NotFoundError('Folder')
    return folder
  }

  async findDrawing(id) {
    const drawing = await Drawing.findByPk(id)
    if (!drawing) throw new NotFoundError('Drawing')
    return drawing
  }

  async getFolderTree() {
    const folders = await DrawingFolder.findAll({ order: [['name', 'ASC']] })
    const nodes = new Map(folders.map((folder) => [folder.id, {
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId || null,
      children: [],
    }]))
    const roots = []
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : null
      if (parent) parent.children.push(node)
      else roots.push(node)
    }
    const sortTree = (items) => {
      items.sort((a, b) => a.name.localeCompare(b.name))
      items.forEach((item) => sortTree(item.children))
    }
    sortTree(roots)
    return roots
  }

  async browse(rawFolderId) {
    const folderId = this.parseFolderId(rawFolderId)
    let folder = null
    if (folderId) folder = await this.findFolder(folderId)

    const [folders, drawings, allFolders] = await Promise.all([
      DrawingFolder.findAll({ where: { parentId: folderId }, order: [['name', 'ASC']] }),
      Drawing.findAll({ where: { folderId }, order: [['name', 'ASC']] }),
      DrawingFolder.findAll({ attributes: ['id', 'name', 'parentId'] }),
    ])
    const folderMap = new Map(allFolders.map((row) => [row.id, row]))

    return {
      folder: folder ? serializeFolder(folder) : null,
      breadcrumbs: folderId ? buildBreadcrumbs(folderId, folderMap) : [],
      folders: folders.map(serializeFolder),
      drawings: drawings.map(serializeDrawing),
    }
  }

  async searchDrawings(query) {
    const q = String(query || '').trim()
    if (!q) return []
    const like = `%${q}%`
    const rows = await Drawing.findAll({
      where: {
        [Op.or]: [
          { name: { [Op.iLike]: like } },
          { drawingNo: { [Op.iLike]: like } },
          { revision: { [Op.iLike]: like } },
          sqlWhere(fn('concat', col('name'), col('extension')), { [Op.iLike]: like }),
        ],
      },
      order: [['name', 'ASC']],
      limit: 100,
    })
    const folders = await DrawingFolder.findAll({ attributes: ['id', 'name', 'parentId'] })
    const folderMap = new Map(folders.map((row) => [row.id, row]))
    return rows.map((drawing) => ({
      ...serializeDrawing(drawing),
      folderPath: buildFolderPath(drawing.folderId, folderMap),
    }))
  }

  async createFolder(data, user) {
    const name = normalizeName(data.name, 'Folder name')
    const parentId = data.parentId || null
    if (parentId) await this.findFolder(parentId)
    await assertUniqueFolderName(name, parentId)
    const folder = await DrawingFolder.create({
      name,
      parentId,
      createdBy: user?.id || null,
    })
    return serializeFolder(folder)
  }

  async updateFolder(id, data) {
    const folder = await this.findFolder(id)
    const patch = {}
    if (data.name !== undefined && data.name !== null) {
      patch.name = normalizeName(data.name, 'Folder name')
    }
    if (data.parentId !== undefined) {
      const newParentId = data.parentId || null
      if (newParentId !== (folder.parentId || null)) {
        if (newParentId) {
          await this.findFolder(newParentId)
          const allFolders = await DrawingFolder.findAll({ attributes: ['id', 'parentId'] })
          const descendants = collectSubtreeFolderIds(folder.id, allFolders)
          if (descendants.includes(newParentId)) {
            throw new AppError(400, 'Cannot move a folder into itself or one of its subfolders')
          }
        }
        patch.parentId = newParentId
      }
    }
    const targetName = patch.name ?? folder.name
    const targetParentId = patch.parentId !== undefined ? patch.parentId : (folder.parentId || null)
    await assertUniqueFolderName(targetName, targetParentId, folder.id)
    if (Object.keys(patch).length > 0) await folder.update(patch)
    return serializeFolder(folder)
  }

  async getFolderSummary(id) {
    await this.findFolder(id)
    const allFolders = await DrawingFolder.findAll({ attributes: ['id', 'parentId'] })
    const ids = collectSubtreeFolderIds(id, allFolders)
    const drawingCount = await Drawing.count({ where: { folderId: { [Op.in]: ids } } })
    return { folderCount: ids.length - 1, drawingCount }
  }

  async deleteFolder(id) {
    await this.findFolder(id)
    return sequelize.transaction(async (transaction) => {
      const allFolders = await DrawingFolder.findAll({ attributes: ['id', 'parentId'], transaction })
      const ids = collectSubtreeFolderIds(id, allFolders)
      const drawingCount = await Drawing.count({ where: { folderId: { [Op.in]: ids } }, transaction })
      await Drawing.destroy({ where: { folderId: { [Op.in]: ids } }, transaction })
      await DrawingFolder.destroy({ where: { id: { [Op.in]: ids } }, transaction })
      return { folderCount: ids.length - 1, drawingCount }
    })
  }

  async createDrawing(data, user) {
    const extension = deriveExtension(data.originalName)
    const fallbackName = path.basename(String(data.originalName || ''), path.extname(String(data.originalName || '')))
    const name = normalizeDrawingName(data.name || fallbackName, extension)
    const folderId = data.folderId || null
    if (folderId) await this.findFolder(folderId)
    await assertUniqueDrawingName(name, extension, folderId)
    const drawing = await Drawing.create({
      name,
      extension,
      folderId,
      fileKey: data.fileKey,
      url: data.url,
      mimetype: data.mimetype || null,
      size: data.size != null ? Math.round(Number(data.size)) : null,
      drawingNo: normalizeOptional(data.drawingNo),
      revision: normalizeOptional(data.revision),
      uploadedBy: user?.id || null,
    })
    return serializeDrawing(drawing)
  }

  async updateDrawing(id, data) {
    const drawing = await this.findDrawing(id)
    const patch = {}
    if (data.name !== undefined && data.name !== null) {
      patch.name = normalizeDrawingName(data.name, drawing.extension)
    }
    if (data.folderId !== undefined) {
      const newFolderId = data.folderId || null
      if (newFolderId) await this.findFolder(newFolderId)
      patch.folderId = newFolderId
    }
    if (data.drawingNo !== undefined) patch.drawingNo = normalizeOptional(data.drawingNo)
    if (data.revision !== undefined) patch.revision = normalizeOptional(data.revision)

    const targetName = patch.name ?? drawing.name
    const targetFolderId = patch.folderId !== undefined ? patch.folderId : (drawing.folderId || null)
    await assertUniqueDrawingName(targetName, drawing.extension, targetFolderId, drawing.id)
    if (Object.keys(patch).length > 0) await drawing.update(patch)
    return serializeDrawing(drawing)
  }

  async deleteDrawing(id) {
    const drawing = await this.findDrawing(id)
    await drawing.destroy()
    return { id }
  }
}

const drawingService = new DrawingService()

module.exports = { DrawingService, drawingService }
