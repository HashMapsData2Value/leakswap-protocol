import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import * as prettier from 'prettier'
import ts from 'typescript'

const root = resolve(import.meta.dirname, '..')
const variants = [
  ['leak_swap', 'LeakSwap', 'leak_swap_secp256k1', 'LeakSwapSecp256k1', 'leakyVerifyEd25519'],
  ['leak_swap_asa', 'AsaLeakSwap', 'leak_swap_asa_secp256k1', 'AsaLeakSwapSecp256k1', 'verifySignature'],
]

export async function generateSecp256k1Contracts({ check = false } = {}) {
  for (const [originalDirectory, originalName, outputDirectory, outputName, verifier] of variants) {
    const original = resolve(root, `smart_contracts/${originalDirectory}/contract.algo.ts`)
    const output = resolve(root, `smart_contracts/${outputDirectory}/contract.algo.ts`)
    const source = ts.createSourceFile(original, readFileSync(original, 'utf8'), ts.ScriptTarget.Latest, true)
    const factory = ts.factory
    const statements = (text) => {
      const parsed = ts.createSourceFile('replacement.ts', text, ts.ScriptTarget.Latest, true)
      const synthetic = (node) => {
        ts.setTextRange(node, { pos: -1, end: -1 })
        ts.forEachChild(node, synthetic)
      }
      parsed.statements.forEach(synthetic)
      return parsed.statements
    }
    const changes = { class: 0, creation: 0, verifier: 0, sponsor: 0, keyLengths: 0 }
    const transformed = ts.transform(source, [
      (context) => {
        const visit = (node) => {
          if (ts.isClassDeclaration(node) && node.name?.text === originalName) {
            changes.class++
            return factory.updateClassDeclaration(
              node,
              node.modifiers,
              factory.createIdentifier(outputName),
              node.typeParameters,
              node.heritageClauses,
              node.members.map((member) => ts.visitNode(member, visit)),
            )
          }
          if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            if (node.moduleSpecifier.text === './sponsor_address.algo') {
              changes.sponsor++
              return factory.updateImportDeclaration(
                node,
                node.modifiers,
                node.importClause,
                factory.createStringLiteral(`../${originalDirectory}/sponsor_address.algo`),
                node.attributes,
              )
            }
            if (
              node.moduleSpecifier.text.endsWith('/op') &&
              node.importClause?.namedBindings &&
              ts.isNamedImports(node.importClause.namedBindings)
            ) {
              const bindings = factory.updateNamedImports(
                node.importClause.namedBindings,
                node.importClause.namedBindings.elements.filter(
                  (element) => !['extract', 'ed25519verifyBare'].includes(element.name.text),
                ),
              )
              return factory.updateImportDeclaration(
                node,
                node.modifiers,
                factory.updateImportClause(
                  node.importClause,
                  node.importClause.isTypeOnly,
                  node.importClause.name,
                  bindings,
                ),
                node.moduleSpecifier,
                node.attributes,
              )
            }
          }
          if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
            if (node.name.text === verifier) {
              changes.verifier++
              const publicKey = node.parameters[1].name.getText(source)
              return factory.updateMethodDeclaration(
                node,
                node.modifiers,
                node.asteriskToken,
                factory.createIdentifier(verifier === 'leakyVerifyEd25519' ? 'leakyVerifySecp256k1' : verifier),
                node.questionToken,
                node.typeParameters,
                node.parameters,
                node.type,
                factory.createBlock(statements(`verifyLeakySecp256k1(signature, ${publicKey});`), true),
              )
            }
            if (node.name.text === 'createApplication') {
              changes.creation++
              return factory.updateMethodDeclaration(
                node,
                node.modifiers,
                node.asteriskToken,
                node.name,
                node.questionToken,
                node.typeParameters,
                node.parameters,
                node.type,
                factory.createBlock(
                  [
                    ...statements('ensureBudget(2400); validateSecp256k1KeyShares(aliXternalPK, xinXternalPK);'),
                    ...node.body.statements.map((statement) => ts.visitNode(statement, visit)),
                  ],
                  true,
                ),
              )
            }
          }
          if (ts.isIdentifier(node) && node.text === 'leakyVerifyEd25519')
            return factory.createIdentifier('leakyVerifySecp256k1')
          if (
            ts.isBinaryExpression(node) &&
            ts.isPropertyAccessExpression(node.left) &&
            ['aliXternalPK.length', 'xinXternalPK.length'].includes(node.left.getText(source)) &&
            node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
            ts.isNumericLiteral(node.right) &&
            node.right.text === '32'
          ) {
            changes.keyLengths++
            return factory.updateBinaryExpression(node, node.left, node.operatorToken, factory.createNumericLiteral(64))
          }
          return ts.visitEachChild(node, visit, context)
        }
        return (node) => ts.visitNode(node, visit)
      },
    ])
    try {
      assert.deepEqual(
        changes,
        { class: 1, creation: 1, verifier: 1, sponsor: 1, keyLengths: originalName === 'AsaLeakSwap' ? 2 : 0 },
        'Unexpected source contract transformation surface',
      )
      const updated = factory.updateSourceFile(transformed.transformed[0], [
        ...statements("import { validateSecp256k1KeyShares, verifyLeakySecp256k1 } from '../shared/secp256k1.algo';"),
        ...transformed.transformed[0].statements,
      ])
      const options = await prettier.resolveConfig(output, { editorconfig: true })
      const contents = await prettier.format(ts.createPrinter({ removeComments: true }).printFile(updated), {
        ...options,
        filepath: output,
      })
      if (check)
        assert.equal(readFileSync(output, 'utf8'), contents, `Generated secp256k1 contract drift: ${outputName}`)
      else {
        mkdirSync(dirname(output), { recursive: true })
        writeFileSync(output, contents)
      }
      console.log(`${check ? 'Checked' : 'Generated'} ${outputName}`)
    } finally {
      transformed.dispose()
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await generateSecp256k1Contracts({ check: process.argv.includes('--check') })
}
