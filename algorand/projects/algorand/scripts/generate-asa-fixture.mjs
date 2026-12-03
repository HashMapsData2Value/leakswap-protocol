import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import ts from 'typescript'

export function generateAsaFixture({
  assetId,
  feeRecipient,
  curve = 'ed25519',
  outputPath = 'tests/fixtures/asa_localnet.algo.ts',
} = {}) {
  assert.ok(['ed25519', 'secp256k1'].includes(curve), 'Unsupported ASA fixture curve')
  if (assetId !== undefined) assert.match(String(assetId), /^[1-9][0-9]*$/)
  if (feeRecipient !== undefined) assert.match(feeRecipient, /^[A-Z2-7]{58}$/)
  assert.match(outputPath, /^tests\/fixtures\/[a-zA-Z0-9_-]+\.algo\.ts$/)
  const sourcePath = `smart_contracts/${curve === 'secp256k1' ? 'leak_swap_asa_secp256k1' : 'leak_swap_asa'}/contract.algo.ts`
  const className = curve === 'secp256k1' ? 'AsaLeakSwapSecp256k1' : 'AsaLeakSwap'
  const source = ts.createSourceFile(
    'contract.algo.ts',
    readFileSync(sourcePath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const factory = ts.factory
  let changed = 0
  const result = ts.transform(source, [
    (context) => {
      function visit(node) {
        if (ts.isClassDeclaration(node) && node.name?.text === className) {
          return factory.updateClassDeclaration(
            node,
            node.modifiers,
            factory.createIdentifier('LocalnetAsaFixture'),
            node.typeParameters,
            node.heritageClauses,
            node.members.map((member) => ts.visitNode(member, visit)),
          )
        }
        if (
          ts.isImportDeclaration(node) &&
          ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text.startsWith('.')
        ) {
          return factory.updateImportDeclaration(
            node,
            node.modifiers,
            node.importClause,
            factory.createStringLiteral(
              relative(dirname(resolve(outputPath)), resolve(dirname(sourcePath), node.moduleSpecifier.text)),
            ),
            node.attributes,
          )
        }
        if (
          ts.isMethodDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          ['acceptsAsset', 'feeRecipient'].includes(node.name.text)
        ) {
          changed++
          const expression =
            node.name.text === 'acceptsAsset'
              ? factory.createBinaryExpression(
                  factory.createPropertyAccessExpression(factory.createIdentifier('asset'), 'id'),
                  assetId === undefined ? ts.SyntaxKind.GreaterThanToken : ts.SyntaxKind.EqualsEqualsEqualsToken,
                  factory.createNumericLiteral(assetId === undefined ? 0 : String(assetId)),
                )
              : feeRecipient === undefined
                ? factory.createPropertyAccessExpression(factory.createIdentifier('Global'), 'creatorAddress')
                : factory.createCallExpression(factory.createIdentifier('Account'), undefined, [
                    factory.createStringLiteral(feeRecipient),
                  ])
          return factory.updateMethodDeclaration(
            node,
            node.modifiers,
            node.asteriskToken,
            node.name,
            node.questionToken,
            node.typeParameters,
            node.parameters,
            node.type,
            factory.createBlock([factory.createReturnStatement(expression)], true),
          )
        }
        return ts.visitEachChild(node, visit, context)
      }
      return (root) => ts.visitNode(root, visit)
    },
  ])
  try {
    assert.equal(changed, 2, 'Only the test allowlist and treasury must be substituted')
    mkdirSync('tests/fixtures', { recursive: true })
    writeFileSync(outputPath, ts.createPrinter().printFile(result.transformed[0]))
  } finally {
    result.dispose()
  }
}
