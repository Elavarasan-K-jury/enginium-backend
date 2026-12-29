const { DataTypes, Model } = require('sequelize')
const sequelize = require('../config/database')

class FAIMaterialProcess extends Model {}

FAIMaterialProcess.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    plantId: { type: DataTypes.UUID, allowNull: false, field: 'plant_id' },
    faiReportId: { type: DataTypes.UUID, allowNull: false, field: 'fai_report_id' },
    lineNo: { type: DataTypes.INTEGER, allowNull: true, field: 'line_no' },
    materialProcessName: { type: DataTypes.STRING(500), allowNull: true, field: 'material_process_name' },
    specRevNumber: { type: DataTypes.STRING(255), allowNull: true, field: 'spec_rev_number' },
    supplierName: { type: DataTypes.STRING(500), allowNull: true, field: 'supplier_name' },
    supplierCode: { type: DataTypes.STRING(255), allowNull: true, field: 'supplier_code' },
    certOfConformanceNo: { type: DataTypes.STRING(255), allowNull: true, field: 'cert_of_conformance_no' },
    customerApprovalVerification: { type: DataTypes.STRING(255), allowNull: true, defaultValue: 'N/A', field: 'customer_approval_verification' },
    functionalTestReq: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false, field: 'functional_test_req' },
    certificateUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'certificate_url' },
    certificateFileName: { type: DataTypes.STRING(255), allowNull: true, field: 'certificate_file_name' },
    certificateEntries: { type: DataTypes.JSONB, allowNull: true, defaultValue: [], field: 'certificate_entries' },
    sourceType: { type: DataTypes.STRING(50), allowNull: true, field: 'source_type' },
    sourceKey: { type: DataTypes.STRING(255), allowNull: true, field: 'source_key' },
  },
  { sequelize, tableName: 'fai_material_processes', paranoid: true }
)

module.exports = FAIMaterialProcess
