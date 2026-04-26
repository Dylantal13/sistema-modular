-- CreateTable
CREATE TABLE "sale_documents" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "invoiceNumber" INTEGER,
    "recipientName" TEXT,
    "recipientDoc" TEXT,
    "cae" TEXT,
    "caeExpiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sale_documents_tenantId_saleId_idx" ON "sale_documents"("tenantId", "saleId");

-- CreateIndex
CREATE INDEX "sale_documents_tenantId_docType_idx" ON "sale_documents"("tenantId", "docType");

-- AddForeignKey
ALTER TABLE "sale_documents" ADD CONSTRAINT "sale_documents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_documents" ADD CONSTRAINT "sale_documents_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
